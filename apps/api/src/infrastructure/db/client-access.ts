import type { AccessMode } from "@prisma/client";
import type { Transaction } from "./environment.ts";
import { permitsClientAccess } from "../../domain/client-access.ts";

export function membership(subject: string) {
  return subject.startsWith("password:")
    ? { local: true, accountId: subject.slice(9) }
    : { local: false, accountId: subject };
}

// SAML identities are scoped to a single tenant. Other methods must not
// inherit the entitlements of an SSO-only organization.
export function ssoRequirement(subject: string) {
  return subject.startsWith("saml:")
    ? { OR: [{ requireSso: false }, { identities: { some: { subject, active: true } }, signingCertificate: { not: null } }] }
    : { requireSso: false };
}

export async function canAccessClient(db: Transaction, subject: string, clientId: string) {
  const client = await db.oidcClient.findUnique({ where: { id: clientId }, select: { accessMode: true } });
  if (!client) return false;
  const { local, accountId } = membership(subject);
  const query = {
    where: { accountId, inactiveAt: null, organization: {
      clientAccess: { some: { clientId } },
      ...ssoRequirement(subject),
    } },
    select: { role: true },
  } as const;
  const memberships = client.accessMode === "all" ? [] : local
    ? await db.customerOrganizationMember.findMany(query) : await db.customerOrganizationExternalMember.findMany(query);
  return permitsClientAccess(client.accessMode, memberships);
}

export function accessOperations(tx: Transaction) {
  async function revoke(clientIds: string[], subject?: string) {
    if (!clientIds.length) return;
    await tx.oidcRecord.deleteMany({ where: {
      kind: { in: ["AuthorizationCode", "AccessToken", "RefreshToken"] },
      OR: clientIds.map(id => ({ payload: { path: ["clientId"], equals: id } })),
      ...(subject && { payload: { path: ["accountId"], equals: subject } }),
    } });
  }

  return {
    async setMembershipActive(subject: string, organizationId: string, active: boolean) {
      const { local, accountId } = membership(subject);
      const query = {
        where: { accountId, organizationId, inactiveAt: active ? { not: null } : null },
        data: { inactiveAt: active ? null : new Date() },
      };
      const { count } = local ? await tx.customerOrganizationMember.updateMany(query)
        : await tx.customerOrganizationExternalMember.updateMany(query);
      if (count) {
        if (!active) await tx.scopedApiKey.updateMany({
          where: { organizationId, revokedAt: null, ...(local ? { localAccountId: accountId } : { externalAccountId: accountId }) },
          data: { revokedAt: new Date() },
        });
      }
      return count;
    },
    async changeRole(subject: string, organizationId: string, role: string) {
      const { local, accountId } = membership(subject);
      const customRoleSlug = role === "admin" || role === "member" ? null : role;
      if (customRoleSlug && !await tx.customRole.findFirst({ where: { organizationId, slug: customRoleSlug } })) return 0;
      const base = role === "admin" ? "admin" : "member";
      const query = { where: { organizationId, accountId }, data: { role: base, customRoleSlug } } as const;
      const { count } = local ? await tx.customerOrganizationMember.updateMany(query)
        : await tx.customerOrganizationExternalMember.updateMany(query);
      return count;
    },
    async revokeOrganizationTokens(organizationId: string) {
      const links = await tx.clientOrganization.findMany({ where: { organizationId }, select: { clientId: true } });
      await revoke(links.map(link => link.clientId));
    },
    async revokeOrganizationAccess(subject: string, organizationId: string) {
      const clients = await tx.clientOrganization.findMany({ where: { organizationId }, select: { clientId: true } });
      await revoke(clients.map(({ clientId }) => clientId), subject);
    },
    async replaceClientAccess(id: string, { accessMode, organizationIds }: { accessMode: AccessMode; organizationIds: string[] }) {
      const count = await tx.customerOrganization.count({ where: { id: { in: organizationIds } } });
      if (count !== organizationIds.length) return false;
      await tx.oidcClient.update({ where: { id }, data: { accessMode } });
      await tx.clientOrganization.deleteMany({ where: { clientId: id } });
      if (organizationIds.length) await tx.clientOrganization.createMany({
        data: organizationIds.map(organizationId => ({ clientId: id, organizationId })),
      });
      await revoke([id]);
      return true;
    },
  };
}
