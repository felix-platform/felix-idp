import type { Database, Transaction } from "./environment.ts";
import type { Prisma } from "@prisma/client";
import { dashboardPasswordMethod } from "../../domain/login-methods.ts";
import { lockAdminAccounts } from "./accounts.ts";

async function applyUnlessDuplicate(work: () => Promise<unknown>) {
  try {
    await work();
    return true;
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "P2002") return false;
    throw error;
  }
}

async function insertMember(tx: Transaction, data: Prisma.DashboardMemberUncheckedCreateInput, actor: string) {
  const member = await tx.dashboardMember.create({ data, select: { id: true } });
  await tx.auditEvent.create({ data: { action: "team.member_created", actor, target: `member:${member.id}` } });
}

export function createProvisioningRepository(db: Database) {
  const byId = (id: string) => ({ environmentId_id: { environmentId: db.$environmentId, id } });
  return {
    createAppAccount: (email: string) => applyUnlessDuplicate(() => db.passwordAccount.create({ data: { email } })),

    createMember(email: string) {
      return applyUnlessDuplicate(() => db.$transaction(async tx => {
        await lockAdminAccounts(tx);
        await insertMember(tx, { email }, "CLI");
      }));
    },

    bootstrapMember(email: string, hashPassword: () => Promise<string>) {
      return db.$transaction(async tx => {
        await lockAdminAccounts(tx);
        if (await tx.dashboardMember.findFirst({ select: { id: true } })) return false;
        const passwordHash = await hashPassword();
        await insertMember(tx, { email, passwordHash }, "Bootstrap");
        await tx.loginMethod.upsert({
          where: byId(dashboardPasswordMethod),
          create: { id: dashboardPasswordMethod, enabled: true },
          update: { enabled: true },
        });
        return true;
      });
    },
  };
}
