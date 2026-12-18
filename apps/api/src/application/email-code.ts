import type { LoginMessage } from "../domain/mail.ts";
import type { createEmailCodeRepository } from "../infrastructure/db/email-code.ts";
import { createHmac, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { normalizeEmail } from "../domain/identity.ts";

const codeLifetimeMs = 5 * 60_000;
const sendWindowMs = 15 * 60_000;
export const emailCodeResendSeconds = 60;
const resendDelayMs = emailCodeResendSeconds * 1000;
const maxSends = 5;
const maxAttempts = 5;

type Target = { scope: string; context: string; email: unknown; invitationId?: string };
export type EmailOptions = {
  key: string;
  sendCode(message: LoginMessage): Promise<void>;
  available?: () => Promise<boolean>;
};
export function createEmailCodes({ repository, key, sendCode, available = async () => true }:
  EmailOptions & { repository: ReturnType<typeof createEmailCodeRepository> }) {
  const digest = (...parts: string[]) => createHmac("sha256", key).update(JSON.stringify(parts)).digest("hex");
  // A forwarded invite must not give the bearer a separate send budget for each address.
  const bucket = (scope: string, email: string, invitationId?: string) => invitationId
    ? digest("invitation-code", scope, invitationId) : digest("email-code-account", scope, email);
  return {
    available,
    async send({ scope, context, email: input, invitationId }: Target) {
      const email = normalizeEmail(input);
      if (!email) return false;
      const id = bucket(scope, email, invitationId);
      const contextHash = digest("email-code-browser", scope, context);
      const requestId = randomUUID();
      const code = String(randomInt(1_000_000)).padStart(6, "0");
      const reserved = await repository.transaction(async (tx) => {
        const account = await tx.findAccount(email, scope);
        if (!account) return false;
        await tx.lock(id);
        const current = await tx.findCode(id);
        const now = Date.now();
        const inWindow = current && current.expiresAt.getTime() - codeLifetimeMs > now;
        const recentlySent = current && now - current.sentAt.getTime() < resendDelayMs;
        if (recentlySent || (inWindow && current.sends >= maxSends)) {
          return false;
        }
        const data = {
          requestId, contextHash, accountId: account.id, authVersion: account.authVersion,
          codeHash: digest("email-code-value", id, requestId, code), attempts: 0,
          sends: inWindow ? current.sends + 1 : 1, sentAt: new Date(now),
          validUntil: new Date(now + codeLifetimeMs),
          expiresAt: inWindow ? current.expiresAt : new Date(now + sendWindowMs + codeLifetimeMs),
        };
        await tx.saveCode(id, data);
        return account.id;
      });
      if (!reserved && (scope === "admin-mfa" || invitationId)) return false;
      if (reserved) {
        let sent = false;
        try {
          await sendCode({ email, code, requestId, scope });
          sent = true;
        } catch {
          await repository.recordDeliveryFailure(id, requestId, reserved);
          console.error("IdP email code delivery failed");
          if (scope === "admin-mfa" || invitationId) return false;
        } finally {
          await repository.recordDelivery(reserved, email, scope, sent);
        }
      }
      return true;
    },

    async verify({ scope, context, email: input, code: inputCode, invitationId }: Target & { code: unknown }) {
      const email = normalizeEmail(input);
      if (!email || typeof inputCode !== "string" || !/^\d{6}$/.test(inputCode.trim())) return null;
      const code = inputCode.trim();
      const id = bucket(scope, email, invitationId);
      return repository.transaction(async (tx) => {
        await tx.lock(id);
        const current = await tx.findCode(id);
        if (!current?.codeHash || current.contextHash !== digest("email-code-browser", scope, context)
          || current.attempts >= maxAttempts || current.validUntil <= new Date()) return null;
        const supplied = digest("email-code-value", id, current.requestId, code);
        if (!timingSafeEqual(Buffer.from(current.codeHash, "hex"), Buffer.from(supplied, "hex"))) {
          await tx.incrementAttempts(id);
          return null;
        }
        await tx.consumeCode(id);
        const account = await tx.findAccount(email, scope);
        if (account?.id !== current.accountId || account.authVersion !== current.authVersion) return null;
        await tx.verifyAddress(account.id, account.authVersion, email);
        return account;
      });
    },
  };
}
