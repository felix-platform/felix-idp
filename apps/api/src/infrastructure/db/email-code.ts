import { recordDelivery } from "./user-mail.ts";
import type { DashboardEmailCode } from "@prisma/client";
import type { Database, Transaction } from "./environment.ts";
import { isBootstrapMember } from "./accounts.ts";

export const pendingRegistration = "invitation-signup";

export function createEmailCodeRepository(db: Database, { dashboard = false } = {}) {
  function challengeTransaction(tx: Transaction) {
    const appCode = (id: string) => ({ environmentId_id: { environmentId: tx.$environmentId, id } });
    const update = (id: string, data: { attempts: { increment: number } } | { codeHash: null }) =>
      dashboard ? tx.dashboardEmailCode.update({ where: { id }, data })
        : tx.emailLoginCode.update({ where: appCode(id), data });

    return {
      async findAccount(email: string, scope: string) {
        const where = { email, disabledAt: null };
        const select = { id: true, authVersion: true };
        if (!dashboard && scope === "invitation") {
          const account = await tx.passwordAccount.findFirst({ where: { email }, select: { ...select, disabledAt: true, isAdmin: true } });
          // Verifying an invitation can precede signup. No ordinary sign-in or
          // password reset may ever use this placeholder.
          if (!account) return { id: pendingRegistration, authVersion: 0 };
          if (account.disabledAt || account.isAdmin) return null;
          return { id: account.id, authVersion: account.authVersion };
        }
        if (!dashboard) return tx.passwordAccount.findFirst({ where: { ...where, isAdmin: false }, select });
        const account = await tx.dashboardMember.findFirst({ where, select: { ...select, passwordHash: true } });
        if (!account) return null;
        if (scope === "admin-mfa") return { id: account.id, authVersion: account.authVersion };
        const bootstrap = await isBootstrapMember(tx, account.id);
        // Older initial members may need email verification to set their first password.
        if (bootstrap ? account.passwordHash : scope === "admin-bootstrap-reset") return null;
        return { id: account.id, authVersion: account.authVersion };
      },
      lock: (id: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${id}, 0))`,
      findCode: (id: string) => dashboard ? tx.dashboardEmailCode.findUnique({ where: { id } })
        : tx.emailLoginCode.findUnique({ where: appCode(id) }),
      saveCode(id: string, data: Omit<DashboardEmailCode, "id">) {
        const create = { id, ...data };
        return dashboard ? tx.dashboardEmailCode.upsert({ where: { id }, create, update: data })
          : tx.emailLoginCode.upsert({ where: appCode(id), create, update: data });
      },
      incrementAttempts: (id: string) => update(id, { attempts: { increment: 1 } }),
      consumeCode: (id: string) => update(id, { codeHash: null }),
      async verifyAddress(id: string, authVersion: number, email: string) {
        if (dashboard || id === pendingRegistration) return;
        await tx.passwordAccount.updateMany({
          where: { id, email, authVersion, disabledAt: null, isAdmin: false, emailVerified: false },
          data: { emailVerified: true },
        });
      },
    };
  }

  return {
    transaction: <T>(work: (tx: ReturnType<typeof challengeTransaction>) => Promise<T>) =>
      db.$transaction(tx => work(challengeTransaction(tx))),
    async recordDelivery(id: string, recipient: string, scope: string, sent: boolean) {
      if (dashboard) return;
      await recordDelivery(db, { subject: id === pendingRegistration ? undefined : "password:" + id, recipient, sent,
        kind: scope === "app-reset" ? "password-reset" : "sign-in" });
    },
    recordDeliveryFailure(id: string, requestId: string, accountId: string) {
      const target = dashboard ? `member:${accountId}` : `password:${accountId}`;
      const clear = { where: { id, requestId }, data: { codeHash: null } };
      return db.$transaction([
        dashboard ? db.dashboardEmailCode.updateMany(clear) : db.emailLoginCode.updateMany(clear),
        db.auditEvent.create({ data: { action: "email.delivery_failed", target } }),
      ]);
    },
  };
}
