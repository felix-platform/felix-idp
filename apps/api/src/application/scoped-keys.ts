import { createHash, randomBytes } from "node:crypto";
import type { AdminRepository } from "../infrastructure/db/admin.ts";
import type { Transaction } from "../infrastructure/db/environment.ts";
import { canAccessClient, membership, ssoRequirement } from "../infrastructure/db/client-access.ts";
import type { Input, Mutation, Session } from "./admin.ts";
import { fail } from "./admin-error.ts";
import { organizationIdPattern, permitsClientAccess } from "../domain/client-access.ts";
import { isStringArray } from "../domain/input.ts";
import { permissionPattern } from "../domain/organization-membership.ts";

const appScopes = ["users:read", "organizations:read", "applications:read", "keys:validate"];
const digest = (token: string) => createHash("sha256").update(token).digest("hex");
const fields = {
  id: true, name: true, suffix: true, permissions: true, createdAt: true, createdBy: true,
  expiresAt: true, revokedAt: true, lastUsedAt: true, organizationId: true,
} as const;

function ownerOf(input: Input, listing = false) {
  const { clientId, organizationId, subject } = input;
  if (clientId !== undefined) {
    if (organizationId !== undefined || subject !== undefined || typeof clientId !== "string" || !clientId || clientId.length > 64) fail("invalid_key");
    return { clientId, organizationId: null, localAccountId: null, externalAccountId: null };
  }
  if (organizationId !== undefined && (typeof organizationId !== "string" || !organizationIdPattern.test(organizationId))) fail("invalid_key");
  if (subject !== undefined) {
    if (typeof subject !== "string" || !subject || subject.length > 1024 || (!organizationId && !listing)) fail("invalid_key");
    const { local, accountId } = membership(subject);
    return { clientId: null, organizationId, localAccountId: local ? accountId : null, externalAccountId: local ? null : accountId };
  }
  if (!organizationId) fail("invalid_key");
  return { clientId: null, organizationId, localAccountId: null, externalAccountId: null };
}

type Owner = Pick<ReturnType<typeof ownerOf>, "organizationId" | "localAccountId" | "externalAccountId">;

async function memberGrants(tx: Transaction, owner: Owner) {
  const accountId = owner.localAccountId ?? owner.externalAccountId;
  if (!accountId || !owner.organizationId) return null;
  const subject = owner.localAccountId ? "password:" + accountId : accountId;
  const where = { accountId, organizationId: owner.organizationId, inactiveAt: null, account: { disabledAt: null },
    organization: ssoRequirement(subject) };
  const select = { role: true, customRole: { select: { slug: true, permissions: true } } };
  const result = owner.localAccountId
    ? await tx.customerOrganizationMember.findFirst({ where: { ...where, account: { disabledAt: null, isAdmin: false } }, select })
    : await tx.customerOrganizationExternalMember.findFirst({ where, select });
  if (!result) return null;
  return { subject, role: result.customRole?.slug ?? result.role, permissions: result.customRole?.permissions ?? [] };
}

const authenticated = (now: Date) => ({ revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] });

async function recordUse(tx: Transaction, id: string) {
  const now = new Date();
  const result = await tx.scopedApiKey.updateMany({ where: { id, ...authenticated(now) }, data: { lastUsedAt: now } });
  return result.count === 1;
}

export function scopedKeyActions(repository: AdminRepository, mutate: Mutation) {
  return {
    listScopedKeys(input: Input) {
      const where = ownerOf(input, true);
      return repository.transaction(ops => ops.directory.scopedApiKey.findMany({
        where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: fields,
      }));
    },
    createScopedKey(session: Session, input: Input) {
      const owner = ownerOf(input);
      const name = typeof input.name === "string" ? input.name.trim() : "";
      const { permissions, days } = input;
      if (!name || name.length > 100 || !isStringArray(permissions) || permissions.length > 32 ||
        !permissions.every(p => permissionPattern.test(p)) ||
        (days != null && (typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > 365))) fail("invalid_key");
      const expiresAt = days ? new Date(Date.now() + days * 86400000) : null;
      return mutate(session, async (ops, actor) => {
        if (actor.role !== "admin") fail("environment_access_denied");
        const db = ops.directory;
        let prefix = "aqorg_";
        if (owner.clientId) {
          const client = await db.oidcClient.findUnique({ where: { id: owner.clientId }, select: { draft: true, environmentReadAccess: true } });
          if (!client || client.draft || !permissions.length || !permissions.every(p => appScopes.includes(p))) fail("invalid_key");
          if (!client.environmentReadAccess && permissions.some(p => p !== "keys:validate")) fail("key_read_disabled");
          prefix = "aqapp_";
        } else if (owner.localAccountId || owner.externalAccountId) {
          const member = await memberGrants(db, owner);
          if (!member || !permissions.every(p => member.permissions.includes(p))) fail("invalid_key_membership");
          prefix = "aqusr_";
        } else if (!owner.organizationId || !await ops.readCustomerOrganization(owner.organizationId)) fail("not_found");
        const token = prefix + randomBytes(32).toString("base64url");
        const key = await db.scopedApiKey.create({ data: {
          ...owner, name, tokenHash: digest(token), suffix: token.slice(-4), permissions: [...new Set(permissions)].sort(),
          createdBy: session.member.email, expiresAt,
        }, select: fields });
        await ops.audit("api_key.created", "member:" + actor.id, key.id);
        return { ...key, value: token };
      });
    },
    revokeScopedKey(session: Session, id: string) {
      return mutate(session, async (ops, actor) => {
        if (actor.role !== "admin") fail("environment_access_denied");
        const { count } = await ops.directory.scopedApiKey.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } });
        if (!count) fail("not_found");
        await ops.audit("api_key.revoked", "member:" + actor.id, id);
      });
    },
    // App credentials authorize an individual operation. Owner credentials
    // are opaque to the app and can only be presented to the validation API.
    authenticateApplicationKey(token: string, scope: string) {
      if (!/^aqapp_[\w-]{43}$/.test(token) || !appScopes.includes(scope)) fail("unauthorized");
      return repository.transaction(async ops => {
        const db = ops.directory;
        const key = await db.scopedApiKey.findFirst({ where: {
          tokenHash: digest(token), ...authenticated(new Date()), permissions: { has: scope },
          client: { draft: false, ...(scope !== "keys:validate" && { environmentReadAccess: true }) },
        }, select: { id: true, clientId: true } });
        if (!key?.clientId || !await recordUse(db, key.id)) fail("unauthorized");
        return key.clientId;
      });
    },
    validateOwnerKey(clientId: string, input: Input) {
      const value = input.value;
      if (typeof value !== "string" || !/^aq(?:org|usr)_[\w-]{43}$/.test(value)) fail("unauthorized");
      return repository.transaction(async ops => {
        const db = ops.directory;
        const key = await db.scopedApiKey.findFirst({ where: {
          tokenHash: digest(value), ...authenticated(new Date()), clientId: null, organizationId: { not: null },
        }, select: { id: true, clientId: true, organizationId: true, localAccountId: true,
          externalAccountId: true, expiresAt: true, permissions: true } });
        if (!key?.organizationId) fail("unauthorized");
        const { organizationId, id, expiresAt } = key;
        const app = await db.oidcClient.findUnique({ where: { id: clientId, draft: false },
          select: { accessMode: true, allowedOrganizations: { where: { organizationId } } } });
        if (!app || (app.accessMode !== "all" && !app.allowedOrganizations.length)) fail("unauthorized");
        const userOwned = !!(key.localAccountId || key.externalAccountId);
        const member = userOwned ? await memberGrants(db, key) : null;
        if (userOwned && (!member || !permitsClientAccess(app.accessMode, [member]) ||
          !await canAccessClient(db, member.subject, clientId))) fail("unauthorized");
        const permissions = member ? key.permissions.filter(p => member.permissions.includes(p)) : key.permissions;
        if (!await recordUse(db, id)) fail("unauthorized");
        return { id, expiresAt, permissions, owner: member
          ? { type: "user", id: member.subject, organizationId, role: member.role }
          : { type: "organization", id: organizationId } };
      });
    },
  };
}
