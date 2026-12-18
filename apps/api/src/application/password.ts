import type { AccountVersion } from "../domain/identity.ts";
import type { createPasswordRepository } from "../infrastructure/db/password.ts";
import { normalizeEmail } from "../domain/identity.ts";

const maxFailures = 5;

export function createPasswordService({ repository, hashPassword, matchesPassword }: {
  repository: ReturnType<typeof createPasswordRepository>;
  hashPassword(password: string): Promise<string>;
  matchesPassword(password: string, encoded: string | null): Promise<boolean>;
}) {
  return {
    async reset(account: AccountVersion, password: string) {
      return repository.reset(account, await hashPassword(password));
    },
    async verify(email: unknown, password: unknown, bootstrapOnly = false) {
      const normalized = normalizeEmail(email);
      if (!normalized || typeof password !== "string" || password.length > 256 || !password) return null;

      const account = await repository.findByEmail(normalized, bootstrapOnly);
      const active = account?.passwordHash && !account.disabledAt && (!account.lockedUntil || account.lockedUntil <= new Date());
      const matches = await matchesPassword(password, active ? account.passwordHash : null);
      if (!active) return null;
      if (!matches) {
        await repository.recordFailure(account, maxFailures);
        return null;
      }
      return await repository.clearFailures(account)
        ? { id: account.id, authVersion: account.authVersion } : null;
    },
  };
}
