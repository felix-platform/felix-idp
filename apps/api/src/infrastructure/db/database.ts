import { rootEnvironment } from "../../domain/issuer.ts";
import { environmentDatabase, type Database } from "./environment.ts";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { idpDatabaseUrl, idpSchema } from "./db-url.ts";

export function createDatabase(connectionString = process.env.DATABASE_URL) {
  const pool = new PrismaClient({
    // The adapter writes UTC timestamps. Keep the PostgreSQL session in UTC
    // even when the customer's database has a different default time zone.
    adapter: new PrismaPg({
      connectionString: idpDatabaseUrl(connectionString),
      connectionTimeoutMillis: 5000,
      options: "-c TimeZone=UTC",
    }, { schema: idpSchema }),
  });
  return environmentDatabase(pool, rootEnvironment).$extends({
    client: {
      $forEnvironment: (id: string) => environmentDatabase(pool, id),
      $pruneAll: () => pruneAll(pool),
    },
  });
}

export async function checkDatabaseReadiness(db: Database) {
  await db.dashboardMember.findFirst({ select: { role: true, credentialId: true, sessions: { take: 1, select: { pending: true, replacingFactor: true } } } });
  await db.ipAllowlist.findFirst({ select: { networks: true, requireMfa: true } });
  return db.$queryRaw`
    SELECT "UserInvitation"."role", "CustomerOrganizationMember"."joinedAt", "CustomerOrganizationExternalMember"."joinedAt",
      "OidcClient"."environmentReadAccess", "OidcClient"."maxSessionSeconds", "CustomerOrganization"."requireSso",
      "CustomerOrganizationMember"."inactiveAt", "CustomerOrganizationExternalMember"."customRoleSlug", "PasswordAccount"."createdAt",
      "PasswordAccount"."emailVerified", "ExternalAccount"."emailVerified",
      "ExternalAccount"."createdAt", "ExternalAccount"."avatar", "DashboardMember"."avatar",
      "CustomerOrganization"."externalId" FROM "felix_idp"."OidcClient",
      "felix_idp"."PasswordAccount", "felix_idp"."ExternalAccount",
      "felix_idp"."OidcRecord", "felix_idp"."DashboardMember",
      "felix_idp"."DashboardSession", "felix_idp"."DashboardEmailCode", "felix_idp"."EnvironmentApiKey",
      "felix_idp"."EmailProviderSettings", "felix_idp"."CustomerOrganization",
      "felix_idp"."UserInvitation", "felix_idp"."CustomerOrganizationMember",
      "felix_idp"."CustomerOrganizationExternalMember", "felix_idp"."ScopedApiKey",
      "felix_idp"."SessionHistory", "felix_idp"."CustomRole", "felix_idp"."ApplicationSession", "felix_idp"."UserMailEvent" LIMIT 0
  `;
}

export function checkDatabaseHealth(db: Database) {
  return db.$queryRaw`SELECT 1`;
}

export function pruneExpiredRecords(db: ReturnType<typeof createDatabase>) {
  return db.$pruneAll();
}

function pruneAll(db: PrismaClient) {
  const where = { expiresAt: { lte: new Date() } };
  return db.$transaction([
    db.sessionHistory.deleteMany({ where: { expiresAt: { lte: new Date(Date.now() - 30 * 86400000) } } }),
    db.applicationSession.deleteMany({ where }),
    db.externalLogin.deleteMany({ where }),
    db.oidcRecord.deleteMany({ where }),
    db.adminSession.deleteMany({ where }),
    db.dashboardSession.deleteMany({ where }),
    db.dashboardEmailCode.deleteMany({ where }),
    db.emailLoginCode.deleteMany({ where }),
    db.samlCacheEntry.deleteMany({ where }),
  ]);
}
