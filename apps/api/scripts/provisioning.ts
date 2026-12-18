import { createProvisioningService, ProvisioningError } from "../src/application/provisioning.ts";
import { createDatabase } from "../src/infrastructure/db/database.ts";
import { createProvisioningRepository } from "../src/infrastructure/db/provisioning.ts";

export async function runProvisioning(work: (service: ReturnType<typeof createProvisioningService>) => Promise<void>,
  success: string, failure?: string) {
  const db = createDatabase();
  try {
    await work(createProvisioningService(createProvisioningRepository(db)));
    console.log(success);
  } catch (error) {
    console.error(error instanceof ProvisioningError ? error.message : failure ?? (error instanceof Error ? error.message : "Provisioning failed"));
    process.exitCode = 1;
  } finally {
    await db.$disconnect();
  }
}
