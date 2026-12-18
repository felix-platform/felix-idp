import type { createProvisioningRepository } from "../infrastructure/db/provisioning.ts";

export class ProvisioningError extends Error {}

export function createProvisioningService(repository: ReturnType<typeof createProvisioningRepository>) {
  return {
    async createAccount(email: string, dashboardMember: boolean) {
      if (dashboardMember) {
        if (!await repository.createMember(email)) throw new ProvisioningError("This email already belongs to a dashboard member");
      } else if (!await repository.createAppAccount(email)) {
        throw new ProvisioningError("This email already has an email account");
      }
    },
  };
}
