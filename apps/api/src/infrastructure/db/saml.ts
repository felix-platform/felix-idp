import { reconcile } from "../../application/directory.ts";
import type { Database, Transaction } from "./environment.ts";
import { externalSubject, normalizeEmail, type SamlIdentity } from "../../domain/identity.ts";
import type { SamlCacheEntry } from "@prisma/client";
import { createHash } from "node:crypto";
import { samlLifetimeMs as lifetime } from "../../application/saml-login.ts";

const hash = (...values: string[]) => createHash("sha256").update(JSON.stringify(values)).digest("base64url");

function createCache(db: Transaction, flow: string, trust: string) {
  const key = (id: string) => hash("request", flow, id);
  function consume(lookup: string) {
    return db.$queryRaw<{ value: string }[]>`
      DELETE FROM "aiquis_idp"."SamlCacheEntry"
      WHERE "environmentId" = ${db.$environmentId} AND "id" = ${lookup} AND "flow" = ${flow} AND "expiresAt" > CURRENT_TIMESTAMP
      RETURNING "value"
    `.then(rows => rows[0]?.value ?? null);
  }
  return {
    async saveAsync(id: string, value: string) {
      const createdAt = Date.now();
      await db.samlCacheEntry.create({ data: { id: key(id), flow, value, expiresAt: new Date(createdAt + lifetime) } });
      return { value, createdAt };
    },
    async getAsync(id: string) {
      const row = await db.samlCacheEntry.findFirst({ where: { id: key(id), flow, expiresAt: { gt: new Date() } } });
      return row?.value ?? null;
    },
    consumeAsync: (id: string) => consume(key(id)),
    removeAsync: (id: string | null) => id ? consume(key(id)) : Promise.resolve(null),
    async saveIfAbsentAsync(id: string, value: string, expiresAt: number) {
      const result = await db.samlCacheEntry.createMany({
        data: [{ id: hash("assertion", trust, id), flow: "assertions", value, expiresAt: new Date(expiresAt) }],
        skipDuplicates: true,
      });
      return result.count === 1;
    },
  };
}

export function createSamlRepository(db: Database) {
  return {
    async resolveOrganization(email: string) {
      const connected = { signingCertificate: { not: null }, entraTenant: { not: null } };
      const lookup = (where: import("@prisma/client").Prisma.CustomerOrganizationWhereInput) =>
        db.customerOrganization.findMany({
          where: { ...connected, ...where },
          select: { id: true, originConnection: true, domains: true }, take: 2,
        });
      const matches = await lookup({ identities: { some: { active: true, email: { equals: email, mode: "insensitive" } } } });
      if (matches.length) return matches.length === 1 ? matches[0].id : null;
      const domain = await lookup({ domains: { has: email.split("@")[1] } });
      if (domain.length) return domain.length === 1 ? domain[0].id : null;
      // Preserve first sign-in for the sole migrated Entra connection without configured domains.
      const all = await lookup({});
      return all.length === 1 && all[0].originConnection && !all[0].domains.length ? all[0].id : null;
    },
    organization: (id: string) => db.customerOrganization.findUnique({ where: { id },
      select: { entraTenant: true, signingCertificate: true } }),
    async identity(organizationId: string, externalId: string, signed?: SamlIdentity) {
      const existing = await db.organizationIdentity.findFirst({ where: { organizationId, externalId } });
      if (existing) return existing.active ? existing : null;
      // A new account needs a signed tenant identity. Do not attach it to a
      // password or social account based on an email match.
      const email = normalizeEmail(signed?.email);
      if (!email || !signed) return null;
      const { legacyId, name } = signed;
      return db.$transaction(async tx => {
        const org = await tx.customerOrganization.findFirst({ where: { id: organizationId, jitEnabled: true, signingCertificate: { not: null } } });
        if (!org || (!org.originConnection && !org.domains.includes(email.split("@")[1]))) return null;
        const id = org.originConnection ? signed.id
          : externalSubject("saml:org", { iss: organizationId, sub: externalId }, db.$environmentId);
        const ids = org.originConnection && legacyId ? [id, legacyId] : [id];
        const accounts = await tx.externalAccount.findMany({ where: { id: { in: ids } } });
        const [account] = accounts;
        if (accounts.length > 1 || account?.disabledAt || (account && account.provider !== "saml")) return null;
        const subject = account?.id ?? id;
        if (!account) {
          await tx.externalAccount.create({ data: { id, provider: "saml", email, name } });
        }
        const row = await tx.organizationIdentity.create({ data: { organizationId, subject, externalId, email, name } });
        await reconcile(tx, organizationId, [row.id]);
        return row;
      }).catch(error => {
        if (error?.code === "P2002") return null;
        throw error;
      });
    },
    createCache: (flow: string, trust: string) => createCache(db, flow, trust),
    saveFlow(relay: string, interactionId: string) {
      return db.samlCacheEntry.create({ data: {
        id: hash("flow", relay), flow: relay, value: interactionId, expiresAt: new Date(Date.now() + lifetime),
      } });
    },
    findFlow(relay: string) {
      return db.samlCacheEntry.findFirst({ where: {
        id: hash("flow", relay), flow: relay, expiresAt: { gt: new Date() },
      } });
    },
    async consumeAdminFlow(attempt: SamlCacheEntry) {
      const result = await db.samlCacheEntry.deleteMany({
        where: { id: attempt.id, flow: attempt.flow, value: attempt.value, expiresAt: { gt: new Date() } },
      });
      return result.count === 1;
    },
    async prepareFlow(relay: string, attempt: SamlCacheEntry, identity: SamlIdentity, interactionId = attempt.value) {
      const result = await db.samlCacheEntry.updateMany({
        where: { id: attempt.id, flow: relay, value: attempt.value, expiresAt: { gt: new Date() } },
        data: { value: JSON.stringify({ interactionId, identity }) },
      });
      return result.count === 1;
    },
    completeFlow(attempt: SamlCacheEntry, identity: SamlIdentity) {
      return db.$transaction(async tx => {
        const result = await tx.samlCacheEntry.deleteMany({
          where: { id: attempt.id, value: attempt.value, expiresAt: { gt: new Date() } },
        });
        if (result.count !== 1) return null;
        const row = await tx.organizationIdentity.findFirst({ where: { subject: identity.id, active: true,
          organization: { signingCertificate: { not: null } } } });
        if (!row) return null;
        const member = await tx.customerOrganizationExternalMember.findFirst({
          where: { organizationId: row.organizationId, accountId: row.subject, inactiveAt: null, account: { disabledAt: null } } });
        return member?.accountId ?? null;
      });
    },
  };
}
