import type { createSignInRepository } from "../infrastructure/db/sign-in.ts";
import type { createEmailCodes } from "./email-code.ts";
import type { ExternalClaims } from "./external-login.ts";
import type { createPasswordService } from "./password.ts";
import type { Settings } from "./settings.ts";
import { validNewPassword } from "../domain/password.ts";
import { emailCodeResendSeconds } from "./email-code.ts";
import { externalSubject, normalizeEmail } from "../domain/identity.ts";

export const interactionTtl = 300;

export type PasswordService = ReturnType<typeof createPasswordService>;
type PasswordResult = { busy: true; account?: never } | { busy?: false; account: Awaited<ReturnType<PasswordService["verify"]>> };
export type Credentials = {
  checkPassword(email: unknown, password: unknown, bootstrapOnly?: boolean): Promise<PasswordResult>;
  resetPassword: PasswordService["reset"];
  emailCodes: ReturnType<typeof createEmailCodes>;
  settings: Settings;
};
type LoginInput = Record<string, unknown>;

export function limitPasswordChecks(verify: (email: unknown, password: unknown, service: PasswordService,
  bootstrapOnly?: boolean) => ReturnType<PasswordService["verify"]>) {
  let active = 0;
  return async (...args: Parameters<typeof verify>): Promise<PasswordResult> => {
    if (active >= 4) return { busy: true };
    active++;
    try {
      return { account: await verify(...args) };
    } finally {
      active--;
    }
  };
}

export function createSignIn({ repository, settings, subjectNamespace, hasDirectory, emailCodes, checkPassword, resetPassword }:
  Credentials & { repository: ReturnType<typeof createSignInRepository>; subjectNamespace?: string; hasDirectory(subject?: string): Promise<boolean> }) {
  async function findAccount(accountId: string, authVersion?: number) {
    const provider = accountId.split(":")[0];
    let enabled;
    if (provider === "password") enabled = await settings.enabled("email") || await settings.enabled("password");
    else if (provider === "saml") enabled = await hasDirectory(accountId);
    else enabled = await settings.enabled(provider);
    return enabled ? repository.findActiveAccount(accountId, authVersion) : null;
  }

  return {
    findAccount,
    async methods() {
      const [email, password, microsoft, google, delivery] = await Promise.all([
        settings.enabled("email"), settings.enabled("password"), settings.enabled("microsoft"),
        settings.enabled("google"), emailCodes?.available(),
      ]);
      const directory = await hasDirectory();
      return { email: Boolean(email && delivery), password, reset: Boolean(password && delivery),
        microsoft, google, saml: directory };
    },
    passwordAvailable: () => settings.enabled("password"),
    checkPassword,
    async emailAvailable(reset = false) {
      return await emailCodes?.available() && settings.enabled(reset ? "password" : "email");
    },
    async requestEmailCode(context: string, input: LoginInput) {
      const scope = input?.reset === true ? "app-reset" : "app";
      const sent = await emailCodes.send({ scope, context, email: input?.email });
      return sent ? { ok: true, resendAfterSeconds: emailCodeResendSeconds } : { error: "invalid_email" };
    },
    async verifyEmailCode(context: string, input: LoginInput) {
      const reset = input?.reset === true;
      const password = input?.password;
      if (reset && !validNewPassword(password, input.email)) return { error: "invalid_new_password" };
      const account = await emailCodes.verify({
        scope: reset ? "app-reset" : "app", context, email: input?.email, code: input?.code,
      });
      if (!account) return { error: "invalid_code" };
      if (reset) return typeof password === "string" && await resetPassword(account, password) ? { ok: true } : { error: "invalid_code" };
      return { account };
    },
    async completeLogin(uid: string, clientId: string, accountId: string, authVersion?: number) {
      if (!await findAccount(accountId, authVersion)) return "invalid_credentials";
      // Parallel submissions for the same interaction can complete at most one login.
      return await repository.consumeInteraction(uid, accountId, clientId) ? "ok" : "expired";
    },
    async registerExternalAccount(provider: string, claims: ExternalClaims) {
      const id = externalSubject(provider, claims, subjectNamespace);
      const email = normalizeEmail(claims.email);
      await repository.rememberExternalAccount({
        id, provider, avatar: claims.avatar,
        email: email ?? normalizeEmail(claims.preferred_username),
        emailVerified: !!email && claims.email_verified === true,
        name: typeof claims.name === "string" ? claims.name.slice(0, 254) : null,
      });
      return id;
    },
  };
}
