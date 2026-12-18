import { sessionWriter } from "./oidc-store.ts";
import type { Transaction } from "./environment.ts";
import type { Prisma, UserInvitation } from "@prisma/client";

// Imported clients without a timestamp predate clients created in the dashboard.
export const applicationOrder = [
  { draft: "asc" }, { createdAt: { sort: "asc", nulls: "first" } }, { id: "asc" },
] satisfies Prisma.OidcClientOrderByWithRelationInput[];

const organization = { select: { id: true, name: true } };
const fields = { id: true, role: true, clientId: true, email: true, organizationId: true, organization, createdAt: true, expiresAt: true,
  acceptedAt: true, revokedAt: true, lastSentAt: true, lastAttemptAt: true };

export function invitationRepository(db: Transaction) {
  const byEmail = (email: string) => ({ environmentId_email: { environmentId: db.$environmentId, email } });
  return {
    list({ offset, limit, term, organizationId, state, now }: {
      offset: number; limit: number; term: string; organizationId?: string | null; now: Date;
      state?: "pending" | "expired" | "accepted" | "revoked" | "";
    }) {
      const pending = { acceptedAt: null, revokedAt: null };
      const status = {
        pending: { ...pending, expiresAt: { gt: now } },
        expired: { ...pending, expiresAt: { lte: now } },
        accepted: { acceptedAt: { not: null } },
        revoked: { revokedAt: { not: null } },
      };
      return db.userInvitation.findMany({
        where: { ...(state && status[state]), organizationId,
          ...(term && { email: { contains: term.replaceAll(/[\\%_]/g, "\\$&"), mode: "insensitive" } }) },
        select: fields, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: offset, take: limit,
      });
    },
    exists: (email: string, organizationId: string | null, now: Date) => db.userInvitation.findFirst({
      where: { email, organizationId, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } }, select: { id: true },
    }),
    roleExists: (organizationId: string, slug: string) => db.customRole.findFirst({ where: { organizationId, slug }, select: { slug: true } }),
    organization: (id: string) => db.customerOrganization.findUnique({
      where: { id }, select: { id: true, requireSso: true, networks: true, requireMfa: true },
    }),
    client: (id?: string) => db.oidcClient.findFirst({
      where: { id, draft: false }, orderBy: applicationOrder,
      select: { id: true, name: true, invitationUrl: true, initiateLoginUrl: true, maxSessionSeconds: true,
        accessMode: true, allowedOrganizations: { select: { organizationId: true } } },
    }),
    create: (data: Prisma.UserInvitationUncheckedCreateInput) => db.userInvitation.create({ data, select: fields }),
    byId: (id: string) => db.userInvitation.findUnique({ where: { id }, select: fields }),
    byToken: (tokenHash: string) => db.userInvitation.findUnique({ where: { tokenHash }, select: fields }),
    update: (id: string, data: Prisma.UserInvitationUncheckedUpdateInput) => db.userInvitation.update({ where: { id }, data, select: fields }),
    sent: (id: string, tokenHash: string, lastSentAt: Date) => db.userInvitation.updateMany({ where: { id, tokenHash }, data: { lastSentAt } }),
    account: (email: string) => db.passwordAccount.findUnique({
      where: byEmail(email), select: { id: true, authVersion: true, disabledAt: true, isAdmin: true },
    }),
    saveGrant(id: string, payload: { invitationId: string; accountId: string; clientId: string; emailHash: string }, expiresAt: Date) {
      return db.oidcRecord.create({ data: { kind: "InvitationGrant", id, payload, expiresAt } });
    },
    async grant(id: string) {
      const record = await db.oidcRecord.findFirst({
        where: { kind: "InvitationGrant", id, expiresAt: { gt: new Date() } }, select: { payload: true },
      });
      const data = record?.payload;
      return data && typeof data === "object" && !Array.isArray(data) ? data : null;
    },
    recipient: (id: string) => db.passwordAccount.findFirst({
      where: { id, disabledAt: null, isAdmin: false }, select: { email: true },
    }),
    activeMember: (organizationId: string, accountId: string) => db.customerOrganizationMember.findFirst({
      where: { organizationId, accountId, inactiveAt: null, organization: { requireSso: false } },
      select: { role: true },
    }),
    withSessionWriter: <T>(save: () => Promise<T>) => sessionWriter.run(db, save),
    register: (email: string, passwordHash: string | null) => db.passwordAccount.create({
      data: { email, emailVerified: true, passwordHash }, select: { id: true, authVersion: true },
    }),
    async accept(invite: Pick<UserInvitation, "id" | "organizationId" | "role">, accountId: string, clientId: string, now: Date) {
      const claimed = await db.userInvitation.updateMany({
        where: { id: invite.id, acceptedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { acceptedAt: now, clientId },
      });
      if (claimed.count !== 1) return false;
      if (!invite.organizationId) return true;

      const { organizationId, role } = invite;
      const key = { organizationId, accountId };
      // Never upgrade an existing member or reactivate a disabled membership.
      const membership = await db.customerOrganizationMember.upsert({
        where: { organizationId_accountId: key },
        create: { ...key, role: role === "admin" ? "admin" : "member",
          customRoleSlug: role === "admin" || role === "member" ? null : role },
        update: {}, select: { inactiveAt: true },
      });
      return !membership.inactiveAt;
    },
  };
}
