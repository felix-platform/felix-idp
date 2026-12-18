import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { defineConfig } from "prisma/config";
import { idpDatabaseUrl } from "./apps/api/src/infrastructure/db/db-url.ts";

if (existsSync(".env")) loadEnvFile(".env");

export default defineConfig({
  schema: "apps/api/prisma/schema.prisma",
  migrations: { path: "apps/api/prisma/migrations" },
  datasource: { url: idpDatabaseUrl(process.env.DIRECT_URL || process.env.DATABASE_URL) },
});
