import type { Database, Transaction } from "./environment.ts";
import type { AccountVersion } from "../../domain/identity.ts";
import { Prisma } from "@prisma/client";
import { isBootstrapMember, lockAdminAccounts, revokeAccountAccess, revokeMemberAccess } from "./accounts.ts";

export function createPasswordRepository(db: Database, { dashboard = false } = {}) {
  function update(client: Transaction, args: {
    where: AccountVersion & { disabledAt: null; OR?: ({ lockedUntil: null | { lte: Date } })[] };
    data: { passwordHash?: string; authVersion?: { increment: number }; failures: number; lockedUntil: null };
  }) {
    return dashboard ? client.dashboardMember.updateMany(args) : client.passwordAccount.updateMany(args);
  }
  const appOnly = dashboard ? {} : { isAdmin: false };
  const table = dashboard ? Prisma.sql`"aiquis_idp"."DashboardMember"` : Prisma.sql`"aiquis_idp"."PasswordAccount"`;

  return {
    async findByEmail(email: string, bootstrapOnly = false) {
      const account = dashboard ? await db.dashboardMember.findFirst({ where: { email } })
        : await db.passwordAccount.findFirst({ where: { email, isAdmin: false } });
      if (bootstrapOnly && account && !await isBootstrapMember(db, account.id)) return null;
      return account;
    },
    async recordFailure({ id, authVersion }: AccountVersion, maxFailures: number) {
      await db.$executeRaw`
        UPDATE ${table}
        SET "failures" = CASE WHEN "lockedUntil" IS NULL THEN "failures" + 1 ELSE 1 END,
            "lockedUntil" = CASE
              WHEN "lockedUntil" IS NULL AND "failures" + 1 >= ${maxFailures}
                THEN CURRENT_TIMESTAMP + INTERVAL '15 minutes'
              ELSE NULL
            END
        WHERE "id" = ${id}
          AND "authVersion" = ${authVersion}
          AND "disabledAt" IS NULL
          ${dashboard ? Prisma.empty : Prisma.sql`AND NOT "isAdmin" AND "environmentId" = ${db.$environmentId}`}
          AND ("lockedUntil" IS NULL OR "lockedUntil" <= CURRENT_TIMESTAMP)
      `;
    },
    async clearFailures(account: AccountVersion) {
      const { count } = await update(db, {
        where: { id: account.id, authVersion: account.authVersion, disabledAt: null, ...appOnly,
          OR: [{ lockedUntil: null }, { lockedUntil: { lte: new Date() } }] },
        data: { failures: 0, lockedUntil: null },
      });
      return count === 1;
    },
    async reset(account: AccountVersion, passwordHash: string) {
      return db.$transaction(async (tx) => {
        if (dashboard) await lockAdminAccounts(tx);
        const { count } = await update(tx, {
          where: { id: account.id, authVersion: account.authVersion, disabledAt: null, ...appOnly },
          data: { passwordHash, authVersion: { increment: 1 }, failures: 0, lockedUntil: null },
        });
        if (!count) return false;
        if (dashboard) await revokeMemberAccess(tx, account.id);
        else await revokeAccountAccess(tx, `password:${account.id}`);
        return true;
      });
    },
  };
}
