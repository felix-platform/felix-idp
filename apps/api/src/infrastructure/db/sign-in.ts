import type { Database } from "./environment.ts";
import type { Prisma, ExternalLogin } from "@prisma/client";
import { findActiveAccount } from "./accounts.ts";

export function createSignInRepository(db: Database) {
  return {
    findActiveAccount: (subject: string, authVersion?: number) => findActiveAccount(db, subject, authVersion),
    rememberExternalAccount(identity: Prisma.ExternalAccountUncheckedCreateInput) {
      return db.$transaction(async tx => {
        const created = await tx.externalAccount.createMany({ data: [identity], skipDuplicates: true });
        if (!created.count) await tx.externalAccount.updateMany({
          where: { id: identity.id, provider: identity.provider, disabledAt: null },
          data: { avatar: identity.avatar ?? undefined, email: identity.email, emailVerified: identity.emailVerified },
        });
      });
    },
    consumeInteraction(uid: string, accountId: string, clientId: string) {
      return db.$transaction(async tx => {
        const now = new Date();
        const { count } = await tx.oidcRecord.updateMany({
          where: { kind: "Interaction", id: uid, consumedAt: null, expiresAt: { gt: now } },
          data: { consumedAt: now },
        });
        if (count !== 1) return false;
        await tx.auditEvent.create({ data: { action: "app.sign_in", actor: accountId, target: clientId } });
        return true;
      });
    },
    saveExternalLogin(data: Prisma.ExternalLoginUncheckedCreateInput) {
      return db.externalLogin.create({ data });
    },
    async takeExternalLogin({ state, interactionId, provider }: Pick<ExternalLogin, "state" | "interactionId" | "provider">) {
      const [attempt] = await db.$queryRaw<Pick<ExternalLogin, "nonce" | "verifier" | "configVersion" | "provider">[]>`
        DELETE FROM "felix_idp"."ExternalLogin"
        WHERE "environmentId" = ${db.$environmentId} AND "state" = ${state} AND "interactionId" = ${interactionId}
          AND "provider" = ${provider} AND "expiresAt" > CURRENT_TIMESTAMP
        RETURNING "nonce", "verifier", "configVersion", "provider"
      `;
      return attempt;
    },
  };
}
