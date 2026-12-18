BEGIN;
SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "aiquis_idp"."OidcClient" ADD COLUMN     "accessTokenSeconds" INTEGER,
ADD COLUMN     "allowedOrigins" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "idleTimeoutSeconds" INTEGER,
ADD COLUMN     "initiateLoginUrl" TEXT,
ADD COLUMN     "invitationUrl" TEXT,
ADD COLUMN     "maxSessionSeconds" INTEGER NOT NULL DEFAULT 3600,
ADD COLUMN     "passwordResetUrl" TEXT,
ADD COLUMN     "signOutRedirectUris" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "signUpUrl" TEXT;

-- AlterTable
ALTER TABLE "aiquis_idp"."CustomerOrganization" ADD COLUMN     "jitEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "requireSso" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "aiquis_idp"."UserInvitation" ADD COLUMN     "clientId" TEXT;

-- AlterTable
ALTER TABLE "aiquis_idp"."CustomerOrganizationMember" ADD COLUMN     "customRoleSlug" VARCHAR(64),
ADD COLUMN     "inactiveAt" TIMESTAMPTZ(3);

-- AlterTable
ALTER TABLE "aiquis_idp"."CustomerOrganizationExternalMember" ADD COLUMN     "customRoleSlug" VARCHAR(64),
ADD COLUMN     "inactiveAt" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "aiquis_idp"."CustomRole" (
    "environmentId" TEXT NOT NULL DEFAULT 'default',
    "organizationId" TEXT NOT NULL,
    "slug" VARCHAR(64) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "description" VARCHAR(256) NOT NULL,
    "permissions" TEXT[] NOT NULL,

    CONSTRAINT "CustomRole_pkey" PRIMARY KEY ("organizationId","slug")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."ScopedApiKey" (
    "environmentId" TEXT NOT NULL DEFAULT 'default',
    "id" TEXT NOT NULL,
    "clientId" TEXT,
    "organizationId" TEXT,
    "localAccountId" TEXT,
    "externalAccountId" TEXT,
    "name" VARCHAR(100) NOT NULL,
    "tokenHash" CHAR(64) NOT NULL,
    "suffix" VARCHAR(4) NOT NULL,
    "permissions" TEXT[] NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3),
    "lastUsedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),

    CONSTRAINT "ScopedApiKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."ApplicationSession" (
    "environmentId" TEXT NOT NULL DEFAULT 'default',
    "clientId" TEXT NOT NULL,
    "sessionUid" TEXT NOT NULL,
    "authenticatedAt" TIMESTAMPTZ(3) NOT NULL,
    "lastSeenAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "ApplicationSession_pkey" PRIMARY KEY ("environmentId","clientId","sessionUid")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."UserMailEvent" (
    "environmentId" TEXT NOT NULL DEFAULT 'default',
    "id" TEXT NOT NULL,
    "subject" TEXT,
    "recipient" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "sent" BOOLEAN NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserMailEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CustomRole_environmentId_organizationId_idx" ON "aiquis_idp"."CustomRole"("environmentId", "organizationId");

-- CreateIndex
CREATE UNIQUE INDEX "ScopedApiKey_tokenHash_key" ON "aiquis_idp"."ScopedApiKey"("tokenHash");

-- CreateIndex
CREATE INDEX "ScopedApiKey_environmentId_clientId_createdAt_idx" ON "aiquis_idp"."ScopedApiKey"("environmentId", "clientId", "createdAt");

-- CreateIndex
CREATE INDEX "ScopedApiKey_environmentId_organizationId_createdAt_idx" ON "aiquis_idp"."ScopedApiKey"("environmentId", "organizationId", "createdAt");

-- CreateIndex
CREATE INDEX "ScopedApiKey_localAccountId_organizationId_idx" ON "aiquis_idp"."ScopedApiKey"("localAccountId", "organizationId");

-- CreateIndex
CREATE INDEX "ScopedApiKey_externalAccountId_organizationId_idx" ON "aiquis_idp"."ScopedApiKey"("externalAccountId", "organizationId");

-- CreateIndex
CREATE INDEX "ApplicationSession_expiresAt_idx" ON "aiquis_idp"."ApplicationSession"("expiresAt");

-- CreateIndex
CREATE INDEX "UserMailEvent_environmentId_subject_createdAt_idx" ON "aiquis_idp"."UserMailEvent"("environmentId", "subject", "createdAt");

-- CreateIndex
CREATE INDEX "UserMailEvent_environmentId_recipient_createdAt_idx" ON "aiquis_idp"."UserMailEvent"("environmentId", "recipient", "createdAt");

-- CreateIndex
CREATE INDEX "UserInvitation_environmentId_clientId_idx" ON "aiquis_idp"."UserInvitation"("environmentId", "clientId");

-- CreateIndex
CREATE INDEX "CustomerOrganizationMember_organizationId_customRoleSlug_idx" ON "aiquis_idp"."CustomerOrganizationMember"("organizationId", "customRoleSlug");

-- CreateIndex
CREATE INDEX "CustomerOrganizationExternalMember_organizationId_customRol_idx" ON "aiquis_idp"."CustomerOrganizationExternalMember"("organizationId", "customRoleSlug");

-- AddForeignKey
ALTER TABLE "aiquis_idp"."UserInvitation" ADD CONSTRAINT "UserInvitation_environmentId_clientId_fkey" FOREIGN KEY ("environmentId", "clientId") REFERENCES "aiquis_idp"."OidcClient"("environmentId", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."CustomerOrganizationMember" ADD CONSTRAINT "CustomerOrganizationMember_organizationId_customRoleSlug_fkey" FOREIGN KEY ("organizationId", "customRoleSlug") REFERENCES "aiquis_idp"."CustomRole"("organizationId", "slug") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."CustomerOrganizationExternalMember" ADD CONSTRAINT "CustomerOrganizationExternalMember_organizationId_customRo_fkey" FOREIGN KEY ("organizationId", "customRoleSlug") REFERENCES "aiquis_idp"."CustomRole"("organizationId", "slug") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."CustomRole" ADD CONSTRAINT "CustomRole_environmentId_organizationId_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES "aiquis_idp"."CustomerOrganization"("environmentId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."ScopedApiKey" ADD CONSTRAINT "ScopedApiKey_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."ScopedApiKey" ADD CONSTRAINT "ScopedApiKey_environmentId_clientId_fkey" FOREIGN KEY ("environmentId", "clientId") REFERENCES "aiquis_idp"."OidcClient"("environmentId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."ScopedApiKey" ADD CONSTRAINT "ScopedApiKey_environmentId_organizationId_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES "aiquis_idp"."CustomerOrganization"("environmentId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."ScopedApiKey" ADD CONSTRAINT "ScopedApiKey_organizationId_localAccountId_fkey" FOREIGN KEY ("organizationId", "localAccountId") REFERENCES "aiquis_idp"."CustomerOrganizationMember"("organizationId", "accountId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."ScopedApiKey" ADD CONSTRAINT "ScopedApiKey_organizationId_externalAccountId_fkey" FOREIGN KEY ("organizationId", "externalAccountId") REFERENCES "aiquis_idp"."CustomerOrganizationExternalMember"("organizationId", "accountId") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."ApplicationSession" ADD CONSTRAINT "ApplicationSession_environmentId_clientId_fkey" FOREIGN KEY ("environmentId", "clientId") REFERENCES "aiquis_idp"."OidcClient"("environmentId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."UserMailEvent" ADD CONSTRAINT "UserMailEvent_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;


-- The original connection already allowed signed Entra identities on first sign-in.
UPDATE "aiquis_idp"."CustomerOrganization" SET "jitEnabled" = true WHERE "originConnection" IS TRUE;
ALTER TABLE "aiquis_idp"."ScopedApiKey" ADD CONSTRAINT "ScopedApiKey_owner" CHECK (
  num_nonnulls("clientId", "organizationId") = 1
  AND num_nonnulls("localAccountId", "externalAccountId") <= 1
  AND ("organizationId" IS NOT NULL OR ("localAccountId" IS NULL AND "externalAccountId" IS NULL))
);
ALTER TABLE "aiquis_idp"."CustomerOrganizationMember" ADD CONSTRAINT "local_custom_role_base" CHECK ("customRoleSlug" IS NULL OR role = 'member');
ALTER TABLE "aiquis_idp"."CustomerOrganizationExternalMember" ADD CONSTRAINT "external_custom_role_base" CHECK ("customRoleSlug" IS NULL OR role = 'member');
ALTER TABLE "aiquis_idp"."OidcClient" ADD CONSTRAINT "session_bounds" CHECK (
  "maxSessionSeconds" BETWEEN 300 AND 2592000
  AND "idleTimeoutSeconds" BETWEEN 60 AND "maxSessionSeconds"
  AND "accessTokenSeconds" BETWEEN 60 AND LEAST("maxSessionSeconds", 86400)
);
DO $permissions$
DECLARE
    resource text;
    role_name text;
BEGIN
    FOREACH resource IN ARRAY ARRAY['CustomRole', 'ScopedApiKey', 'UserMailEvent', 'ApplicationSession'] LOOP
        EXECUTE format('REVOKE ALL ON "aiquis_idp".%I FROM PUBLIC', resource);
        FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
            EXECUTE format('REVOKE ALL ON "aiquis_idp".%I FROM %I', resource, role_name);
        END LOOP;
        FOR role_name IN SELECT rolname FROM pg_roles
            WHERE rolname IN ('aiquis_idp_prod_mode', 'erpboost_idp_stg', 'aiquis_idp_stg')
            AND has_table_privilege(oid, 'aiquis_idp."OidcClient"', 'UPDATE')
        LOOP
            EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON "aiquis_idp".%I TO %I', resource, role_name);
        END LOOP;
    END LOOP;
END
$permissions$;
COMMIT;
