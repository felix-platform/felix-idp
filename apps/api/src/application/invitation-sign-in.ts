import { randomBytes } from "node:crypto";
import type { AdminRepository } from "../infrastructure/db/admin.ts";
import type { appSecurity } from "../infrastructure/db/app-security.ts";
import type { Address } from "../domain/ip-allowlist.ts";
import type { AccountVersion } from "../domain/identity.ts";
import type { Input } from "./admin.ts";
import type { Credentials } from "./sign-in.ts";
import { permits } from "../domain/ip-allowlist.ts";
import { acceptsRecipient, invitationEmail, invitationRule } from "../domain/invitation-address.ts";
import { validNewPassword } from "../domain/password.ts";
import { pendingRegistration } from "../infrastructure/db/email-code.ts";
import { allowsInvitedRole, invitationHash, invitationMethod, invitationTarget, pendingInvitation } from "./invitations.ts";
import { emailCodeResendSeconds } from "./email-code.ts";
import { fail } from "./admin-error.ts";

const verificationWindow = 5 * 60_000;
type Services = Pick<Credentials, "checkPassword" | "emailCodes" | "settings"> & {
  repository: AdminRepository;
  security: ReturnType<typeof appSecurity>;
  hashPassword(password: string): Promise<string>;
};

type Login = { accountId: string; method: string; mfa: boolean; ttl: number };
export type InvitationSession = (login: Login) => Promise<{ sessionId: string; uid: string }>;
type Proof = {
  account: AccountVersion | null;
  method: string;
  passwordHash?: string;
  mfa?: boolean;
  codes?: string[];
};
type Context = { address: Address | null; binding?: string; saveSession: InvitationSession };

function tokenHash(token: unknown) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) fail("invitation_not_pending");
  return invitationHash(token);
}

function recipient(input: Input, invite: { email: string; organizationId: string | null }) {
  const email = invitationEmail(input.email === undefined ? invite.email : input.email);
  if (!email || !acceptsRecipient(invite, email)) fail("invalid_invitation_email");
  return email;
}

const factorId = (digest: string, email: string) => "invitation:" + invitationHash(JSON.stringify([digest, email]));

export function createInvitationSignIn({ repository, security, emailCodes, settings, checkPassword, hashPassword }: Services) {
  const store = repository.invitations;
  async function complete(digest: string, email: string, proof: Proof, { address, saveSession }: Context) {
    const result = await repository.transaction(async tx => {
      await tx.lockAccounts();
      const invite = pendingInvitation(await tx.invitations.byToken(digest));
      if (!acceptsRecipient(invite, email)) fail("invalid_invitation_email");
      const { client, organization } = await invitationTarget(tx.invitations, invite);
      const loginMethod = await tx.settings.getMethodStatus(proof.method);
      if (!(loginMethod?.enabled ?? proof.method === "email")) fail("invitation_login_unavailable");
      const existing = await tx.invitations.account(email);
      if (existing?.disabledAt || existing?.isAdmin || existing?.id !== proof.account?.id
        || existing?.authVersion !== proof.account?.authVersion) fail("invitation_recipient_unavailable");
      const account = existing ?? await tx.invitations.register(email, proof.passwordHash ?? null);
      const accountId = "password:" + account.id;
      const policy = await security.policy(accountId, address, tx.directory);
      if (!policy.allowed || (organization && !permits(organization.networks, address))) fail("ip_denied");
      if ((policy.required || organization?.requireMfa) && !proof.mfa) {
        return { step: "factor" as const, accountId, authVersion: account.authVersion };
      }

      if (!await tx.invitations.accept(invite, account.id, client.id, new Date())) fail("invitation_recipient_unavailable");
      if (!await security.canAccess(accountId, client.id, tx.directory)) fail("invitation_client_unavailable");
      // A session and an accepted invitation must either both commit or both roll back.
      const ttl = client.maxSessionSeconds;
      const { sessionId, uid } = await tx.invitations.withSessionWriter(() =>
        saveSession({ accountId, method: proof.method, mfa: !!proof.mfa, ttl }));
      // Keep the verified recipient (which can differ from the invitation address)
      // bound to this provider session and this app, never to a redirect parameter.
      await tx.invitations.saveGrant(uid, {
        invitationId: invite.id, accountId, clientId: client.id, emailHash: invitationHash(email),
      }, new Date(Date.now() + Math.min(ttl, 3600) * 1000));
      await tx.audit("invitation.accepted", accountId, invite.id);
      await tx.audit("app.sign_in", accountId, client.id);
      return { step: "complete" as const, sessionId, ttl, email, codes: proof.codes,
        redirect: client.invitationUrl ?? client.initiateLoginUrl };
    });
    if (result.step === "complete") return result;
    const id = factorId(digest, email);
    const binding = await security.start(id, result.accountId, result.authVersion, proof.method);
    const factor = await security.step(id, binding, "status", null, address);
    if ("error" in factor) fail("factor_invalid");
    return { step: "factor" as const, binding, factor, email };
  }

  return {
    async claim(accountId: string, clientId: string, sessionUid: string) {
      if (!accountId.startsWith("password:")) return;
      const grant = await store.grant(sessionUid);
      if (!grant || grant.accountId !== accountId || grant.clientId !== clientId || typeof grant.invitationId !== "string") return;

      const id = accountId.slice(9);
      const [invite, account, client] = await Promise.all([
        store.byId(grant.invitationId), store.recipient(id), store.client(clientId),
      ]);
      if (!invite?.acceptedAt || invite.revokedAt || invite.clientId !== clientId || !client
        || !account || invitationHash(account.email) !== grant.emailHash || !acceptsRecipient(invite, account.email)) return;
      const base = { id: invite.id, email: account.email };
      if (!invite.organization) return client.accessMode === "all" ? { ...base, organization: null } : undefined;

      const member = await store.activeMember(invite.organization.id, id);
      if (!member) return;
      // An invitation must not upgrade an existing member or undo a demotion.
      const role = invite.role === "admin" && member.role === "admin" ? "admin" : "member";
      if (!allowsInvitedRole(client, invite.organization.id, role)) return;
      return { ...base, organization: { ...invite.organization, role } };
    },

    async preview(input: Input) {
      const invite = pendingInvitation(await store.byToken(tokenHash(input.token)));
      const { client } = await invitationTarget(store, invite);
      const method = await invitationMethod(settings);
      return { email: invite.email, organization: invite.organization?.name ?? null, application: client.name,
        rule: invitationRule(invite), requiresPassword: method === "password" };
    },

    async accept(input: Input, context: Context) {
      const digest = tokenHash(input.token);
      const invite = pendingInvitation(await store.byToken(digest));
      const email = recipient(input, invite);
      const { organization } = await invitationTarget(store, invite);
      if (organization && !permits(organization.networks, context.address)) fail("ip_denied");
      const account = await store.account(email);
      if (account?.disabledAt || account?.isAdmin) fail("invitation_recipient_unavailable");
      const method = await invitationMethod(settings);
      // Only a freshly delivered invitation can verify its original recipient.
      // It is never a sign-in credential for an existing account.
      const recent = invite.lastSentAt && Date.now() - invite.lastSentAt.getTime() < verificationWindow;
      const needsCode = email !== invitationEmail(invite.email) || (account ? method === "email" : !recent);
      if (needsCode) {
        const target = { scope: "invitation", invitationId: invite.id, email };
        const binding = context.binding;
        const challenge = (key: string) => JSON.stringify([digest, email, key]);
        if (input.code === undefined) {
          const key = randomBytes(32).toString("base64url");
          if (!await emailCodes.available()) fail("email_unavailable");
          if (!await emailCodes.send({ ...target, context: challenge(key) })) fail("invitation_code_unavailable");
          return { step: "code" as const, binding: key, email, resendAfterSeconds: emailCodeResendSeconds };
        }
        if (!binding) fail("invalid_code");
        const verified = await emailCodes.verify({ ...target, context: challenge(binding), code: input.code });
        if (!verified || verified.id !== (account?.id ?? pendingRegistration)
          || (account && verified.authVersion !== account.authVersion)) fail("invalid_code");
      }
      let passwordHash: string | undefined;
      if (method === "password") {
        if (account) {
          const result = await checkPassword(email, input.password);
          if (result.busy) fail("busy");
          if (result.account?.id !== account.id || result.account.authVersion !== account.authVersion) fail("invalid_credentials");
        } else {
          if (!validNewPassword(input.password, email)) fail("invalid_new_password");
          passwordHash = await hashPassword(input.password);
        }
      }
      return complete(digest, email, { account, passwordHash, method }, context);
    },

    async factor(action: "begin" | "finish", input: Input, context: Context) {
      const digest = tokenHash(input.token);
      const invite = pendingInvitation(await store.byToken(digest));
      const email = recipient(input, invite);
      const { organization } = await invitationTarget(store, invite);
      if (organization && !permits(organization.networks, context.address)) fail("ip_denied");
      const result = await security.step(factorId(digest, email), context.binding, action, input, context.address);
      if ("error" in result) fail("factor_invalid");
      if (!("accountId" in result)) return { step: "options" as const, options: result };
      if (result.authVersion === undefined || !result.accountId.startsWith("password:")) fail("factor_invalid");
      return complete(digest, email, { account: { id: result.accountId.slice(9), authVersion: result.authVersion },
        method: result.method, mfa: true, codes: result.codes }, context);
    },
  };
}
