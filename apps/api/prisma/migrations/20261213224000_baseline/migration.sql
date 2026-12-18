-- Check before BEGIN so Prisma reports the upgrade instructions on a wrong target.
DO $baseline$
BEGIN
    IF to_regnamespace('erpboost_idp') IS NOT NULL
       OR to_regclass('aiquis_idp."OidcRecord"') IS NOT NULL THEN
        RAISE EXCEPTION 'Existing IdP database detected. Follow the baseline upgrade steps in README.md.';
    END IF;
END
$baseline$;

BEGIN;
SET LOCAL lock_timeout = '8s';

CREATE SCHEMA IF NOT EXISTS "aiquis_idp";
REVOKE ALL ON SCHEMA "aiquis_idp" FROM PUBLIC;

-- CreateEnum
CREATE TYPE "aiquis_idp"."OrganizationRole" AS ENUM ('member', 'admin');

-- CreateEnum
CREATE TYPE "aiquis_idp"."AccessMode" AS ENUM ('all', 'members', 'admins');

-- CreateEnum
CREATE TYPE "aiquis_idp"."ConsoleEnvironmentKind" AS ENUM ('production', 'nonproduction');

-- CreateTable
CREATE TABLE "aiquis_idp"."OidcRecord" (
    "kind" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "consumedAt" TIMESTAMPTZ(3),
    "grantId" TEXT,
    "uid" TEXT,
    "userCode" TEXT,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "OidcRecord_pkey" PRIMARY KEY ("environmentId","kind","id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."ExternalLogin" (
    "state" TEXT NOT NULL,
    "interactionId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "nonce" TEXT NOT NULL,
    "verifier" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "configVersion" TEXT,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "ExternalLogin_pkey" PRIMARY KEY ("state")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."PasswordAccount" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(3),
    "authVersion" INTEGER NOT NULL DEFAULT 0,
    "disabledAt" TIMESTAMPTZ(3),
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "microsoftIdentity" TEXT,
    "googleIdentity" TEXT,
    "createdAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "credentialId" TEXT,
    "factorVersion" INTEGER NOT NULL DEFAULT 0,
    "lastStep" INTEGER,
    "passkey" JSONB,
    "recoveryHashes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "totp" TEXT,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "PasswordAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."AdminSession" (
    "tokenHash" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "authVersion" INTEGER NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "AdminSession_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."DashboardMember" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMPTZ(3),
    "disabledAt" TIMESTAMPTZ(3),
    "authVersion" INTEGER NOT NULL DEFAULT 0,
    "microsoftIdentity" TEXT,
    "googleIdentity" TEXT,
    "displayName" VARCHAR(100),
    "credentialId" TEXT,
    "lastStep" INTEGER,
    "passkey" JSONB,
    "role" TEXT NOT NULL DEFAULT 'admin',
    "totp" TEXT,
    "recoveryHashes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "avatar" BYTEA,

    CONSTRAINT "DashboardMember_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."DashboardSession" (
    "tokenHash" TEXT NOT NULL,
    "memberId" TEXT NOT NULL,
    "authVersion" INTEGER NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "challenge" TEXT,
    "challengeUntil" TIMESTAMPTZ(3),
    "pending" BOOLEAN NOT NULL DEFAULT false,
    "sessionId" TEXT NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "replacingFactor" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "DashboardSession_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."DashboardEmailCode" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "contextHash" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "authVersion" INTEGER NOT NULL,
    "codeHash" TEXT,
    "attempts" INTEGER NOT NULL,
    "sends" INTEGER NOT NULL,
    "sentAt" TIMESTAMPTZ(3) NOT NULL,
    "validUntil" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "DashboardEmailCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."ExternalAccount" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "email" TEXT,
    "name" TEXT,
    "disabledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) DEFAULT CURRENT_TIMESTAMP,
    "credentialId" TEXT,
    "factorVersion" INTEGER NOT NULL DEFAULT 0,
    "lastStep" INTEGER,
    "passkey" JSONB,
    "recoveryHashes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "totp" TEXT,
    "avatar" BYTEA,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "ExternalAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."ClientOrganization" (
    "clientId" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "ClientOrganization_pkey" PRIMARY KEY ("clientId","organizationId")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."OidcClient" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "redirectUris" TEXT[],
    "secret" TEXT NOT NULL,
    "environmentReadAccess" BOOLEAN NOT NULL DEFAULT false,
    "previousSecret" TEXT,
    "previousUntil" TIMESTAMPTZ(3),
    "accessMode" "aiquis_idp"."AccessMode" NOT NULL DEFAULT 'all',
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "OidcClient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."EnvironmentApiKey" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "suffix" VARCHAR(4) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "EnvironmentApiKey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."CustomerOrganization" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "domains" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "externalId" VARCHAR(64),
    "networks" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "requireMfa" BOOLEAN NOT NULL DEFAULT false,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "CustomerOrganization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."UserInvitation" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "organizationId" TEXT,
    "tokenHash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "acceptedAt" TIMESTAMPTZ(3),
    "revokedAt" TIMESTAMPTZ(3),
    "lastSentAt" TIMESTAMPTZ(3),
    "lastAttemptAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "UserInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."CustomerOrganizationMember" (
    "organizationId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "role" "aiquis_idp"."OrganizationRole" NOT NULL DEFAULT 'member',
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "CustomerOrganizationMember_pkey" PRIMARY KEY ("organizationId","accountId")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."CustomerOrganizationExternalMember" (
    "organizationId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "role" "aiquis_idp"."OrganizationRole" NOT NULL DEFAULT 'member',
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "CustomerOrganizationExternalMember_pkey" PRIMARY KEY ("organizationId","accountId")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."LoginMethod" (
    "id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "clientId" TEXT,
    "clientSecret" TEXT,
    "tenantId" TEXT,
    "version" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "LoginMethod_pkey" PRIMARY KEY ("environmentId","id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."EmailLoginCode" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "contextHash" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "authVersion" INTEGER NOT NULL,
    "codeHash" TEXT,
    "attempts" INTEGER NOT NULL,
    "sends" INTEGER NOT NULL,
    "sentAt" TIMESTAMPTZ(3) NOT NULL,
    "validUntil" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "EmailLoginCode_pkey" PRIMARY KEY ("environmentId","id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."SmtpSettings" (
    "id" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "port" INTEGER NOT NULL,
    "username" TEXT NOT NULL,
    "password" TEXT NOT NULL,
    "from" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "SmtpSettings_pkey" PRIMARY KEY ("environmentId","id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."GraphMailSettings" (
    "id" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL,
    "tenantId" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "clientSecret" TEXT NOT NULL,
    "from" TEXT NOT NULL,
    "version" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "GraphMailSettings_pkey" PRIMARY KEY ("environmentId","id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."EmailProviderSettings" (
    "id" TEXT NOT NULL,
    "from" TEXT NOT NULL,
    "region" TEXT,
    "username" TEXT,
    "accountId" TEXT,
    "credential" TEXT NOT NULL,
    "activeSlot" TEXT,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "EmailProviderSettings_pkey" PRIMARY KEY ("environmentId","id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."AuditEvent" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "action" TEXT NOT NULL,
    "actor" TEXT,
    "target" TEXT,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "AuditEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."ConsoleOrganization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "ConsoleOrganization_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ConsoleOrganization_name_key" UNIQUE ("name")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."ConsoleProject" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,

    CONSTRAINT "ConsoleProject_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ConsoleProject_organizationId_name_key" UNIQUE ("organizationId", "name")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."ConsoleEnvironment" (
    "issuer" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "kind" "aiquis_idp"."ConsoleEnvironmentKind",

    CONSTRAINT "ConsoleEnvironment_pkey" PRIMARY KEY ("issuer"),
    CONSTRAINT "ConsoleEnvironment_projectId_name_key" UNIQUE ("projectId", "name")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."DirectoryUser" (
    "accountId" TEXT NOT NULL,
    "externalId" TEXT,
    "name" TEXT,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "DirectoryUser_pkey" PRIMARY KEY ("accountId")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."SamlCacheEntry" (
    "id" TEXT NOT NULL,
    "flow" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "SamlCacheEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."IpAllowlist" (
    "scope" TEXT NOT NULL,
    "networks" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "requireMfa" BOOLEAN NOT NULL DEFAULT false,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "IpAllowlist_pkey" PRIMARY KEY ("environmentId","scope")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."WebhookDelivery" (
    "id" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "destination" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttempt" TIMESTAMP(3) DEFAULT CURRENT_TIMESTAMP,
    "environmentId" TEXT NOT NULL DEFAULT 'default',

    CONSTRAINT "WebhookDelivery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "aiquis_idp"."ManagedEnvironment" (
    "id" TEXT NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "kind" "aiquis_idp"."ConsoleEnvironmentKind" NOT NULL,
    "projectId" TEXT,
    "keyMaterial" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "clientId" TEXT NOT NULL DEFAULT ('client_'::text || replace((gen_random_uuid())::text, '-'::text, ''::text)),

    CONSTRAINT "ManagedEnvironment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ManagedEnvironment_material_check" CHECK (
        ("id" = 'default' AND "keyMaterial" IS NULL)
        OR ("id" ~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'
            AND "keyMaterial" IS NOT NULL AND "projectId" IS NOT NULL)
    ),
    CONSTRAINT "ManagedEnvironment_clientId_format" CHECK ("clientId" ~ '^client_[0-9a-f]{32}$')
);

-- CreateIndex
CREATE INDEX "OidcRecord_expiresAt_idx" ON "aiquis_idp"."OidcRecord"("expiresAt");

-- CreateIndex
CREATE INDEX "OidcRecord_environmentId_kind_grantId_idx" ON "aiquis_idp"."OidcRecord"("environmentId", "kind", "grantId");

-- CreateIndex
CREATE INDEX "OidcRecord_environmentId_kind_uid_idx" ON "aiquis_idp"."OidcRecord"("environmentId", "kind", "uid");

-- CreateIndex
CREATE INDEX "OidcRecord_environmentId_kind_userCode_idx" ON "aiquis_idp"."OidcRecord"("environmentId", "kind", "userCode");

-- CreateIndex
CREATE INDEX "ExternalLogin_expiresAt_idx" ON "aiquis_idp"."ExternalLogin"("expiresAt");

-- CreateIndex
CREATE INDEX "ExternalLogin_environmentId_idx" ON "aiquis_idp"."ExternalLogin"("environmentId");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordAccount_environmentId_email_key" ON "aiquis_idp"."PasswordAccount"("environmentId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordAccount_environmentId_microsoftIdentity_key" ON "aiquis_idp"."PasswordAccount"("environmentId", "microsoftIdentity");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordAccount_environmentId_googleIdentity_key" ON "aiquis_idp"."PasswordAccount"("environmentId", "googleIdentity");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordAccount_environmentId_credentialId_key" ON "aiquis_idp"."PasswordAccount"("environmentId", "credentialId");

-- CreateIndex
CREATE UNIQUE INDEX "PasswordAccount_environmentId_id_key" ON "aiquis_idp"."PasswordAccount"("environmentId", "id");

-- CreateIndex
CREATE INDEX "AdminSession_accountId_idx" ON "aiquis_idp"."AdminSession"("accountId");

-- CreateIndex
CREATE INDEX "AdminSession_expiresAt_idx" ON "aiquis_idp"."AdminSession"("expiresAt");

-- CreateIndex
CREATE INDEX "AdminSession_environmentId_idx" ON "aiquis_idp"."AdminSession"("environmentId");

-- CreateIndex
CREATE UNIQUE INDEX "DashboardMember_credentialId_key" ON "aiquis_idp"."DashboardMember"("credentialId");

-- CreateIndex
CREATE UNIQUE INDEX "DashboardMember_email_key" ON "aiquis_idp"."DashboardMember"("email");

-- CreateIndex
CREATE UNIQUE INDEX "DashboardMember_microsoftIdentity_key" ON "aiquis_idp"."DashboardMember"("microsoftIdentity");

-- CreateIndex
CREATE UNIQUE INDEX "DashboardMember_googleIdentity_key" ON "aiquis_idp"."DashboardMember"("googleIdentity");

-- CreateIndex
CREATE UNIQUE INDEX "DashboardSession_sessionId_key" ON "aiquis_idp"."DashboardSession"("sessionId");

-- CreateIndex
CREATE INDEX "DashboardSession_memberId_idx" ON "aiquis_idp"."DashboardSession"("memberId");

-- CreateIndex
CREATE INDEX "DashboardSession_expiresAt_idx" ON "aiquis_idp"."DashboardSession"("expiresAt");

-- CreateIndex
CREATE INDEX "DashboardEmailCode_accountId_idx" ON "aiquis_idp"."DashboardEmailCode"("accountId");

-- CreateIndex
CREATE INDEX "DashboardEmailCode_expiresAt_idx" ON "aiquis_idp"."DashboardEmailCode"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalAccount_environmentId_credentialId_key" ON "aiquis_idp"."ExternalAccount"("environmentId", "credentialId");

-- CreateIndex
CREATE UNIQUE INDEX "ExternalAccount_environmentId_id_key" ON "aiquis_idp"."ExternalAccount"("environmentId", "id");

-- CreateIndex
CREATE INDEX "ClientOrganization_organizationId_idx" ON "aiquis_idp"."ClientOrganization"("organizationId");

-- CreateIndex
CREATE INDEX "ClientOrganization_environmentId_idx" ON "aiquis_idp"."ClientOrganization"("environmentId");

-- CreateIndex
CREATE UNIQUE INDEX "OidcClient_environmentId_id_key" ON "aiquis_idp"."OidcClient"("environmentId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "EnvironmentApiKey_tokenHash_key" ON "aiquis_idp"."EnvironmentApiKey"("tokenHash");

-- CreateIndex
CREATE INDEX "EnvironmentApiKey_environmentId_createdAt_id_idx" ON "aiquis_idp"."EnvironmentApiKey"("environmentId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "CustomerOrganization_environmentId_createdAt_id_idx" ON "aiquis_idp"."CustomerOrganization"("environmentId", "createdAt", "id");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerOrganization_environmentId_externalId_key" ON "aiquis_idp"."CustomerOrganization"("environmentId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "CustomerOrganization_environmentId_id_key" ON "aiquis_idp"."CustomerOrganization"("environmentId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "UserInvitation_tokenHash_key" ON "aiquis_idp"."UserInvitation"("tokenHash");

-- CreateIndex
CREATE INDEX "UserInvitation_environmentId_createdAt_id_idx" ON "aiquis_idp"."UserInvitation"("environmentId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "UserInvitation_environmentId_email_organizationId_idx" ON "aiquis_idp"."UserInvitation"("environmentId", "email", "organizationId");

-- CreateIndex
CREATE INDEX "CustomerOrganizationMember_accountId_idx" ON "aiquis_idp"."CustomerOrganizationMember"("accountId");

-- CreateIndex
CREATE INDEX "CustomerOrganizationMember_environmentId_idx" ON "aiquis_idp"."CustomerOrganizationMember"("environmentId");

-- CreateIndex
CREATE INDEX "CustomerOrganizationExternalMember_accountId_idx" ON "aiquis_idp"."CustomerOrganizationExternalMember"("accountId");

-- CreateIndex
CREATE INDEX "CustomerOrganizationExternalMember_environmentId_idx" ON "aiquis_idp"."CustomerOrganizationExternalMember"("environmentId");

-- CreateIndex
CREATE INDEX "EmailLoginCode_expiresAt_idx" ON "aiquis_idp"."EmailLoginCode"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "EmailProviderSettings_environmentId_activeSlot_key" ON "aiquis_idp"."EmailProviderSettings"("environmentId", "activeSlot");

-- CreateIndex
CREATE INDEX "AuditEvent_environmentId_createdAt_id_idx" ON "aiquis_idp"."AuditEvent"("environmentId", "createdAt", "id");

-- CreateIndex
CREATE INDEX "AuditEvent_environmentId_actor_createdAt_idx" ON "aiquis_idp"."AuditEvent"("environmentId", "actor", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "DirectoryUser_environmentId_externalId_key" ON "aiquis_idp"."DirectoryUser"("environmentId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "DirectoryUser_environmentId_accountId_key" ON "aiquis_idp"."DirectoryUser"("environmentId", "accountId");

-- CreateIndex
CREATE INDEX "SamlCacheEntry_flow_expiresAt_idx" ON "aiquis_idp"."SamlCacheEntry"("flow", "expiresAt");

-- CreateIndex
CREATE INDEX "SamlCacheEntry_environmentId_idx" ON "aiquis_idp"."SamlCacheEntry"("environmentId");

-- CreateIndex
CREATE INDEX "WebhookDelivery_environmentId_destination_nextAttempt_idx" ON "aiquis_idp"."WebhookDelivery"("environmentId", "destination", "nextAttempt");

-- CreateIndex
CREATE UNIQUE INDEX "ManagedEnvironment_clientId_key" ON "aiquis_idp"."ManagedEnvironment"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "ManagedEnvironment_projectId_name_key" ON "aiquis_idp"."ManagedEnvironment"("projectId", "name");

-- AddForeignKey
ALTER TABLE "aiquis_idp"."OidcRecord" ADD CONSTRAINT "OidcRecord_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."ExternalLogin" ADD CONSTRAINT "ExternalLogin_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."PasswordAccount" ADD CONSTRAINT "PasswordAccount_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."AdminSession" ADD CONSTRAINT "AdminSession_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."AdminSession" ADD CONSTRAINT "AdminSession_environmentId_accountId_fkey" FOREIGN KEY ("environmentId", "accountId") REFERENCES "aiquis_idp"."PasswordAccount"("environmentId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."DashboardSession" ADD CONSTRAINT "DashboardSession_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "aiquis_idp"."DashboardMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."DashboardEmailCode" ADD CONSTRAINT "DashboardEmailCode_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "aiquis_idp"."DashboardMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."ExternalAccount" ADD CONSTRAINT "ExternalAccount_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."ClientOrganization" ADD CONSTRAINT "ClientOrganization_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."ClientOrganization" ADD CONSTRAINT "ClientOrganization_environmentId_clientId_fkey" FOREIGN KEY ("environmentId", "clientId") REFERENCES "aiquis_idp"."OidcClient"("environmentId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."ClientOrganization" ADD CONSTRAINT "ClientOrganization_environmentId_organizationId_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES "aiquis_idp"."CustomerOrganization"("environmentId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."OidcClient" ADD CONSTRAINT "OidcClient_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."EnvironmentApiKey" ADD CONSTRAINT "EnvironmentApiKey_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."CustomerOrganization" ADD CONSTRAINT "CustomerOrganization_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."UserInvitation" ADD CONSTRAINT "UserInvitation_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."UserInvitation" ADD CONSTRAINT "UserInvitation_environmentId_organizationId_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES "aiquis_idp"."CustomerOrganization"("environmentId", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."CustomerOrganizationMember" ADD CONSTRAINT "CustomerOrganizationMember_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."CustomerOrganizationMember" ADD CONSTRAINT "CustomerOrganizationMember_environmentId_organizationId_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES "aiquis_idp"."CustomerOrganization"("environmentId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."CustomerOrganizationMember" ADD CONSTRAINT "CustomerOrganizationMember_environmentId_accountId_fkey" FOREIGN KEY ("environmentId", "accountId") REFERENCES "aiquis_idp"."PasswordAccount"("environmentId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."CustomerOrganizationExternalMember" ADD CONSTRAINT "CustomerOrganizationExternalMember_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."CustomerOrganizationExternalMember" ADD CONSTRAINT "CustomerOrganizationExternalMember_environmentId_organizat_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES "aiquis_idp"."CustomerOrganization"("environmentId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."CustomerOrganizationExternalMember" ADD CONSTRAINT "CustomerOrganizationExternalMember_environmentId_accountId_fkey" FOREIGN KEY ("environmentId", "accountId") REFERENCES "aiquis_idp"."ExternalAccount"("environmentId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."LoginMethod" ADD CONSTRAINT "LoginMethod_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."EmailLoginCode" ADD CONSTRAINT "EmailLoginCode_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."SmtpSettings" ADD CONSTRAINT "SmtpSettings_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."GraphMailSettings" ADD CONSTRAINT "GraphMailSettings_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."EmailProviderSettings" ADD CONSTRAINT "EmailProviderSettings_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."AuditEvent" ADD CONSTRAINT "AuditEvent_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."ConsoleProject" ADD CONSTRAINT "ConsoleProject_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES "aiquis_idp"."ConsoleOrganization"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."ConsoleEnvironment" ADD CONSTRAINT "ConsoleEnvironment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "aiquis_idp"."ConsoleProject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."DirectoryUser" ADD CONSTRAINT "DirectoryUser_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."DirectoryUser" ADD CONSTRAINT "DirectoryUser_environmentId_accountId_fkey" FOREIGN KEY ("environmentId", "accountId") REFERENCES "aiquis_idp"."PasswordAccount"("environmentId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."SamlCacheEntry" ADD CONSTRAINT "SamlCacheEntry_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."IpAllowlist" ADD CONSTRAINT "IpAllowlist_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."WebhookDelivery" ADD CONSTRAINT "WebhookDelivery_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "aiquis_idp"."ManagedEnvironment" ADD CONSTRAINT "ManagedEnvironment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "aiquis_idp"."ConsoleProject"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Environment-scoped records default to this row, including on standalone installations.
INSERT INTO "aiquis_idp"."ManagedEnvironment" ("id", "name", "kind")
VALUES ('default', 'Production', 'production');

-- Keep dashboard data and environment keys private even with project-wide default grants.
REVOKE ALL ON "aiquis_idp"."DashboardMember", "aiquis_idp"."DashboardSession",
    "aiquis_idp"."DashboardEmailCode", "aiquis_idp"."ManagedEnvironment" FROM PUBLIC;

DO $permissions$
DECLARE
    role_name text;
BEGIN
    FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
        EXECUTE format('REVOKE ALL ON "aiquis_idp"."DashboardMember", "aiquis_idp"."DashboardSession",
            "aiquis_idp"."DashboardEmailCode", "aiquis_idp"."ManagedEnvironment" FROM %I', role_name);
    END LOOP;

    IF EXISTS (
        SELECT FROM pg_roles
        WHERE rolname = 'aiquis_idp_prod_mode' AND has_schema_privilege(oid, 'aiquis_idp', 'USAGE')
    ) THEN
        GRANT SELECT, INSERT, UPDATE ON "aiquis_idp"."ManagedEnvironment" TO aiquis_idp_prod_mode;
    END IF;

    IF EXISTS (
        SELECT FROM pg_roles
        WHERE rolname = 'erpboost_idp_stg'
          AND has_schema_privilege(oid, 'aiquis_idp', 'USAGE')
          AND has_table_privilege(oid, 'aiquis_idp."PasswordAccount"', 'SELECT')
          AND has_table_privilege(oid, 'aiquis_idp."AdminSession"', 'INSERT')
    ) THEN
        REVOKE ALL ON "aiquis_idp"."DashboardMember", "aiquis_idp"."DashboardSession",
            "aiquis_idp"."DashboardEmailCode" FROM erpboost_idp_stg;
        GRANT SELECT, INSERT, UPDATE ON "aiquis_idp"."DashboardMember" TO erpboost_idp_stg;
        GRANT SELECT, INSERT, DELETE ON "aiquis_idp"."DashboardSession" TO erpboost_idp_stg;
        GRANT SELECT, INSERT, UPDATE, DELETE ON "aiquis_idp"."DashboardEmailCode" TO erpboost_idp_stg;
    END IF;
END
$permissions$;

COMMIT;
