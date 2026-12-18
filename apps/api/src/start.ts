import { once } from "node:events";
import { checkDatabaseReadiness, createDatabase, pruneExpiredRecords } from "./infrastructure/db/database.ts";
import { environmentMethods, loadKeys, readConfig } from "./infrastructure/config.ts";
import { discoverUpstream } from "./infrastructure/auth/discover.ts";
import { smtpFromEnvironment } from "./infrastructure/mail/smtp.ts";
import { bootstrapAdmin, prepareProjects, createEmailCodes, createIdpServer, createSettings } from "./runtime.ts";

let database: ReturnType<typeof createDatabase> | undefined;
try {
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
    throw new Error("TLS certificate verification is required");
  }
  const { admin, ...config } = readConfig(process.env);
  const keys = await loadKeys(config.keysFile);
  const db = createDatabase();
  database = db;
  await checkDatabaseReadiness(db);
  const encryptionKey = process.env.IDP_CONFIG_ENCRYPTION_KEY?.trim();
  if (!encryptionKey) throw new Error("IDP_CONFIG_ENCRYPTION_KEY is required");
  const settings = createSettings({ db, encryptionKey, discoverUpstream,
    initialSmtp: smtpFromEnvironment(process.env) });
  await settings.seed({ client: config.client, methods: environmentMethods(process.env) });
  if (admin && await bootstrapAdmin(db, admin)) console.log("Initial dashboard administrator created");
  const emailCodes = createEmailCodes({ db, key: encryptionKey,
    sendCode: settings.sendCode, available: settings.emailAvailable });
  const projects = config.adminEnvironments.managedProjects
    ? await prepareProjects({ ...config, settings, db }) : undefined;
  const server = createIdpServer({ ...config, keys, settings, db, emailCodes, projects });
  server.listen(config.port, config.host);
  await once(server, "listening");
  console.log(`Felix IdP listening for ${config.issuer.origin}`);

  let pruning = false;
  const prune = async () => {
    if (pruning) return;
    pruning = true;
    try {
      await pruneExpiredRecords(db);
    } catch {
      console.error("IdP cleanup failed");
    } finally {
      pruning = false;
    }
  };
  const cleanupTimer = setInterval(prune, 60_000).unref();
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      clearInterval(cleanupTimer);
      server.close(() => void db.$disconnect());
    });
  }
} catch (error) {
  console.error(`IdP startup failed: ${error instanceof Error ? error.message.split("\n")[0] : "unknown error"}`);
  await database?.$disconnect();
  process.exitCode = 1;
}
