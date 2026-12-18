import type { AdminRepository } from "../infrastructure/db/admin.ts";
import type { Input, Mutation, Session } from "./admin.ts";
import type { Settings } from "./settings.ts";
import { fail } from "./admin-error.ts";
import { issuerId } from "../domain/issuer.ts";
import { createHash, randomBytes } from "node:crypto";
import { builtInRole, rolePattern } from "../domain/organization-membership.ts";
import { invitationEmail } from "../domain/invitation-address.ts";

const pageSize = 20;
const lifetime = 7 * 24 * 60 * 60 * 1000;
type Store = AdminRepository["invitations"];
type Invitation = NonNullable<Awaited<ReturnType<Store["byId"]>>>;
export const invitationHash = (token: string) => createHash("sha256").update(token).digest("hex");

function stateOf(invite: Invitation, now: Date) {
  if (invite.acceptedAt) return "accepted";
  if (invite.revokedAt) return "revoked";
  return invite.expiresAt <= now ? "expired" : "pending";
}

function present(invite: Invitation, now: Date) {
  const { lastAttemptAt, ...data } = invite;
  return { ...data, state: stateOf(invite, now) };
}

export function pendingInvitation(invite: Invitation | null) {
  if (!invite || stateOf(invite, new Date()) !== "pending") fail("invitation_not_pending");
  return invite;
}

export function allowsInvitedRole(client: NonNullable<Awaited<ReturnType<Store["client"]>>>, organizationId: string | null, role: string) {
  return client.accessMode === "all" || (
    client.allowedOrganizations.some(item => item.organizationId === organizationId)
    && (client.accessMode !== "admins" || role === "admin")
  );
}

export async function invitationTarget(store: Store, { clientId, organizationId, role }: {
  clientId?: string | null; organizationId: string | null; role: string;
}) {
  const organization = organizationId ? await store.organization(organizationId) ?? fail("not_found") : null;
  if (organization?.requireSso) fail("invitation_sso_required");
  if (organizationId && !builtInRole(role) && !await store.roleExists(organizationId, role)) fail("invalid_invitation_role");
  // Preserve the target of issued invitations. Never pick a different app on denial.
  const client = await store.client(clientId ?? undefined);
  if (!client || !allowsInvitedRole(client, organizationId, role)) fail("invitation_client_unavailable");
  return { client, organization };
}

export async function invitationMethod(settings: Settings) {
  if (await settings.enabled("email") && await settings.emailAvailable()) return "email";
  if (await settings.enabled("password")) return "password";
  fail("invitation_login_unavailable");
}

export function createInvitations({ mutate, repository, issuer, settings }: {
  mutate: Mutation; repository: AdminRepository; issuer: URL; settings: Settings;
}) {
  async function send(invite: Invitation, token: string) {
    const url = new URL(issuerId(issuer) + "/invitation");
    url.hash = token;
    let sent = false;
    try {
      await settings.sendUserInvitation(invite.email, url.href, invite.organization?.name);
      sent = true;
    } catch {
      return { ...present(invite, new Date()), delivery: "failed" };
    } finally {
      await repository.invitationDelivery(invite.email, sent);
    }
    const lastSentAt = new Date();
    await repository.invitations.sent(invite.id, invitationHash(token), lastSentAt);
    return { ...present({ ...invite, lastSentAt }, lastSentAt), delivery: "sent" };
  }

  return {
    async userMail(subject: string, page: number) {
      if (!Number.isInteger(page) || page < 1 || page > 10000) fail("invalid_page");
      return await repository.userMail(subject, page) ?? fail("not_found");
    },
    async userInvitations(page: number, { q, status, organizationId }: { q?: string; status?: string; organizationId?: string }) {
      const term = (q ?? "").trim();
      if (term.length > 254 || (status !== undefined && status !== "" && status !== "pending" && status !== "accepted"
        && status !== "expired" && status !== "revoked")
        || (organizationId && !/^[\w-]{1,64}$/.test(organizationId))) fail("invalid_invitation_filter");
      const now = new Date();
      const offset = (Number.isSafeInteger(page) && page > 0 && page <= 10000 ? page - 1 : 0) * pageSize;
      const invites = await repository.invitations.list({
        offset, limit: pageSize + 1, term, organizationId: organizationId || undefined, state: status, now,
      });
      return { invitations: invites.slice(0, pageSize).map(invite => present(invite, now)), hasMore: invites.length > pageSize };
    },

    async createUserInvitation(session: Session, input: Input) {
      const email = invitationEmail(input?.email);
      if (!email) fail("invalid_email");
      const organizationId = input?.organizationId ?? null;
      const role = input.role === undefined ? "member" : input.role;
      if (typeof role !== "string" || !rolePattern.test(role) || (!organizationId && role !== "member")) fail("invalid_invitation_role");
      if (input.clientId != null) fail("invalid_client");
      if (organizationId !== null && (typeof organizationId !== "string" || !/^[\w-]{1,64}$/.test(organizationId))) fail("invalid_organization");
      if (!await settings.emailAvailable()) fail("email_unavailable");
      const token = randomBytes(32).toString("base64url");
      const invite = await mutate(session, async (tx, actor) => {
        if (actor.role !== "admin") fail("environment_access_denied");
        const now = new Date();
        const { client: { id: clientId } } = await invitationTarget(tx.invitations, { organizationId, role });
        if (await tx.invitations.exists(email, organizationId, now)) fail("invitation_exists");
        const account = await tx.invitations.account(email);
        if (account?.disabledAt || account?.isAdmin) fail("invitation_recipient_unavailable");
        await invitationMethod(settings);
        const created = await tx.invitations.create({ email, organizationId, role, clientId, tokenHash: invitationHash(token), expiresAt: new Date(+now + lifetime) });
        await tx.audit("invitation.created", `member:${actor.id}`, created.id);
        return created;
      });
      return send(invite, token);
    },

    async resendUserInvitation(session: Session, id: string) {
      if (!await settings.emailAvailable()) fail("email_unavailable");
      const token = randomBytes(32).toString("base64url");
      const invite = await mutate(session, async (tx, actor) => {
        if (actor.role !== "admin") fail("environment_access_denied");
        const current = pendingInvitation(await tx.invitations.byId(id));
        const { client } = await invitationTarget(tx.invitations, current);
        await invitationMethod(settings);
        const now = new Date();
        if (+now - +current.lastAttemptAt < 60_000) fail("invitation_resend_wait");
        const updated = await tx.invitations.update(id, {
          clientId: client.id, tokenHash: invitationHash(token), expiresAt: new Date(+now + lifetime), lastSentAt: null, lastAttemptAt: now,
        });
        await tx.audit("invitation.resent", `member:${actor.id}`, id);
        return updated;
      });
      return send(invite, token);
    },

    revokeUserInvitation: (session: Session, id: string) => mutate(session, async (tx, actor) => {
      if (actor.role !== "admin") fail("environment_access_denied");
      pendingInvitation(await tx.invitations.byId(id));
      await tx.invitations.update(id, { revokedAt: new Date() });
      await tx.audit("invitation.revoked", `member:${actor.id}`, id);
    }),
  };
}
