BEGIN;
SET LOCAL lock_timeout = '8s';

CREATE SCHEMA IF NOT EXISTS "felix_idp";
REVOKE ALL ON SCHEMA "felix_idp" FROM PUBLIC;

-- Enums
CREATE TYPE felix_idp."AccessMode" AS ENUM (
    'all',
    'members',
    'admins'
);

CREATE TYPE felix_idp."ConsoleEnvironmentKind" AS ENUM (
    'production',
    'nonproduction'
);

CREATE TYPE felix_idp."OrganizationRole" AS ENUM (
    'member',
    'admin'
);

-- Tables
CREATE TABLE felix_idp."AdminSession" (
    "tokenHash" text NOT NULL,
    "accountId" text NOT NULL,
    "authVersion" integer NOT NULL,
    "expiresAt" timestamp(3) with time zone NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL
);

CREATE TABLE felix_idp."ApplicationSession" (
    "environmentId" text DEFAULT 'default'::text NOT NULL,
    "clientId" text NOT NULL,
    "sessionUid" text NOT NULL,
    "authenticatedAt" timestamp(3) with time zone NOT NULL,
    "lastSeenAt" timestamp(3) with time zone NOT NULL,
    "expiresAt" timestamp(3) with time zone NOT NULL
);

CREATE TABLE felix_idp."AuditEvent" (
    id text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    action text NOT NULL,
    actor text,
    target text,
    "environmentId" text DEFAULT 'default'::text NOT NULL
);

CREATE TABLE felix_idp."ClientOrganization" (
    "clientId" text NOT NULL,
    "organizationId" text NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL
);

CREATE TABLE felix_idp."ConsoleEnvironment" (
    issuer text NOT NULL,
    name text NOT NULL,
    "projectId" text NOT NULL,
    kind felix_idp."ConsoleEnvironmentKind"
);

CREATE TABLE felix_idp."ConsoleOrganization" (
    id text NOT NULL,
    name text NOT NULL
);

CREATE TABLE felix_idp."ConsoleProject" (
    id text NOT NULL,
    name text NOT NULL,
    "organizationId" text NOT NULL
);

CREATE TABLE felix_idp."CustomRole" (
    "environmentId" text DEFAULT 'default'::text NOT NULL,
    "organizationId" text NOT NULL,
    slug character varying(64) NOT NULL,
    name character varying(80) NOT NULL,
    description character varying(256) NOT NULL,
    permissions text[] NOT NULL
);

CREATE TABLE felix_idp."CustomerOrganization" (
    id text NOT NULL,
    name character varying(100) NOT NULL,
    domains text[] DEFAULT ARRAY[]::text[],
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "externalId" character varying(64),
    networks text[] DEFAULT ARRAY[]::text[],
    "requireMfa" boolean DEFAULT false NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL,
    "directoryHash" text,
    "directoryUpdatedAt" timestamp(3) without time zone,
    "entraTenant" text,
    "signingCertificate" text,
    "originConnection" boolean,
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL,
    "jitEnabled" boolean DEFAULT false NOT NULL,
    "requireSso" boolean DEFAULT false NOT NULL
);

CREATE TABLE felix_idp."CustomerOrganizationExternalMember" (
    "organizationId" text NOT NULL,
    "accountId" text NOT NULL,
    role felix_idp."OrganizationRole" DEFAULT 'member'::felix_idp."OrganizationRole" NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL,
    "customRoleSlug" character varying(64),
    "inactiveAt" timestamp(3) with time zone,
    "joinedAt" timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT external_custom_role_base CHECK ((("customRoleSlug" IS NULL) OR (role = 'member'::felix_idp."OrganizationRole")))
);

CREATE TABLE felix_idp."CustomerOrganizationMember" (
    "organizationId" text NOT NULL,
    "accountId" text NOT NULL,
    role felix_idp."OrganizationRole" DEFAULT 'member'::felix_idp."OrganizationRole" NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL,
    "customRoleSlug" character varying(64),
    "inactiveAt" timestamp(3) with time zone,
    "joinedAt" timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT local_custom_role_base CHECK ((("customRoleSlug" IS NULL) OR (role = 'member'::felix_idp."OrganizationRole")))
);

CREATE TABLE felix_idp."DashboardEmailCode" (
    id text NOT NULL,
    "requestId" text NOT NULL,
    "contextHash" text NOT NULL,
    "accountId" text NOT NULL,
    "authVersion" integer NOT NULL,
    "codeHash" text,
    attempts integer NOT NULL,
    sends integer NOT NULL,
    "sentAt" timestamp(3) with time zone NOT NULL,
    "validUntil" timestamp(3) with time zone NOT NULL,
    "expiresAt" timestamp(3) with time zone NOT NULL
);

CREATE TABLE felix_idp."DashboardMember" (
    id text NOT NULL,
    email text NOT NULL,
    "passwordHash" text,
    failures integer DEFAULT 0 NOT NULL,
    "lockedUntil" timestamp(3) with time zone,
    "disabledAt" timestamp(3) with time zone,
    "authVersion" integer DEFAULT 0 NOT NULL,
    "microsoftIdentity" text,
    "googleIdentity" text,
    "displayName" character varying(100),
    "credentialId" text,
    "lastStep" integer,
    passkey jsonb,
    role text DEFAULT 'admin'::text NOT NULL,
    totp text,
    "recoveryHashes" text[] DEFAULT ARRAY[]::text[],
    avatar bytea
);

CREATE TABLE felix_idp."DashboardSession" (
    "tokenHash" text NOT NULL,
    "memberId" text NOT NULL,
    "authVersion" integer NOT NULL,
    "expiresAt" timestamp(3) with time zone NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    challenge text,
    "challengeUntil" timestamp(3) with time zone,
    pending boolean DEFAULT false NOT NULL,
    "sessionId" text NOT NULL,
    "startedAt" timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "replacingFactor" boolean DEFAULT false NOT NULL
);

CREATE TABLE felix_idp."DirectoryUser" (
    "accountId" text NOT NULL,
    "externalId" text,
    name text,
    "environmentId" text DEFAULT 'default'::text NOT NULL
);

CREATE TABLE felix_idp."EmailLoginCode" (
    id text NOT NULL,
    "requestId" text NOT NULL,
    "contextHash" text NOT NULL,
    "accountId" text NOT NULL,
    "authVersion" integer NOT NULL,
    "codeHash" text,
    attempts integer NOT NULL,
    sends integer NOT NULL,
    "sentAt" timestamp(3) with time zone NOT NULL,
    "validUntil" timestamp(3) with time zone NOT NULL,
    "expiresAt" timestamp(3) with time zone NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL
);

CREATE TABLE felix_idp."EmailProviderSettings" (
    id text NOT NULL,
    "from" text NOT NULL,
    region text,
    username text,
    "accountId" text,
    credential text NOT NULL,
    "activeSlot" text,
    "environmentId" text DEFAULT 'default'::text NOT NULL
);

CREATE TABLE felix_idp."EnvironmentApiKey" (
    id text NOT NULL,
    name character varying(100) NOT NULL,
    "tokenHash" text NOT NULL,
    suffix character varying(4) NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL
);

CREATE TABLE felix_idp."ExternalAccount" (
    id text NOT NULL,
    provider text NOT NULL,
    email text,
    name text,
    "disabledAt" timestamp(3) with time zone,
    "createdAt" timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP,
    "credentialId" text,
    "factorVersion" integer DEFAULT 0 NOT NULL,
    "lastStep" integer,
    passkey jsonb,
    "recoveryHashes" text[] DEFAULT ARRAY[]::text[],
    totp text,
    avatar bytea,
    "environmentId" text DEFAULT 'default'::text NOT NULL,
    "firstName" character varying(100),
    "lastName" character varying(100),
    "externalId" character varying(64),
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL
);

CREATE TABLE felix_idp."ExternalLogin" (
    state text NOT NULL,
    "interactionId" text NOT NULL,
    provider text NOT NULL,
    nonce text NOT NULL,
    verifier text NOT NULL,
    "expiresAt" timestamp(3) with time zone NOT NULL,
    "configVersion" text,
    "environmentId" text DEFAULT 'default'::text NOT NULL
);

CREATE TABLE felix_idp."GraphMailSettings" (
    id text NOT NULL,
    enabled boolean NOT NULL,
    "tenantId" text NOT NULL,
    "clientId" text NOT NULL,
    "clientSecret" text NOT NULL,
    "from" text NOT NULL,
    version text NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL
);

CREATE TABLE felix_idp."IpAllowlist" (
    scope text NOT NULL,
    networks text[] DEFAULT ARRAY[]::text[],
    "requireMfa" boolean DEFAULT false NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL
);

CREATE TABLE felix_idp."LoginMethod" (
    id text NOT NULL,
    enabled boolean NOT NULL,
    "clientId" text,
    "clientSecret" text,
    "tenantId" text,
    version text NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL
);

CREATE TABLE felix_idp."ManagedEnvironment" (
    id text NOT NULL,
    name character varying(100) NOT NULL,
    kind felix_idp."ConsoleEnvironmentKind" NOT NULL,
    "projectId" text,
    "keyMaterial" text,
    "createdAt" timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "clientId" text DEFAULT ('client_'::text || replace((gen_random_uuid())::text, '-'::text, ''::text)) NOT NULL,
    CONSTRAINT "ManagedEnvironment_clientId_format" CHECK (("clientId" ~ '^client_[0-9a-f]{32}$'::text)),
    CONSTRAINT "ManagedEnvironment_material_check" CHECK ((((id = 'default'::text) AND ("keyMaterial" IS NULL)) OR ((id ~ '^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$'::text) AND ("keyMaterial" IS NOT NULL) AND ("projectId" IS NOT NULL))))
);

CREATE TABLE felix_idp."OidcClient" (
    id text NOT NULL,
    name text NOT NULL,
    "redirectUris" text[],
    secret text NOT NULL,
    "environmentReadAccess" boolean DEFAULT false NOT NULL,
    "previousSecret" text,
    "previousUntil" timestamp(3) with time zone,
    "accessMode" felix_idp."AccessMode" DEFAULT 'all'::felix_idp."AccessMode" NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL,
    "createdAt" timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP,
    draft boolean DEFAULT false NOT NULL,
    "accessTokenSeconds" integer,
    "allowedOrigins" text[] DEFAULT ARRAY[]::text[] NOT NULL,
    "idleTimeoutSeconds" integer,
    "initiateLoginUrl" text,
    "invitationUrl" text,
    "maxSessionSeconds" integer DEFAULT 3600 NOT NULL,
    "passwordResetUrl" text,
    "signOutRedirectUris" text[] DEFAULT ARRAY[]::text[] NOT NULL,
    "signUpUrl" text,
    CONSTRAINT session_bounds CHECK (
        "maxSessionSeconds" BETWEEN 300 AND 2592000
        AND "idleTimeoutSeconds" BETWEEN 60 AND "maxSessionSeconds"
        AND "accessTokenSeconds" BETWEEN 60 AND LEAST("maxSessionSeconds", 86400)
    )
);

CREATE TABLE felix_idp."OidcRecord" (
    kind text NOT NULL,
    id text NOT NULL,
    payload jsonb NOT NULL,
    "expiresAt" timestamp(3) with time zone NOT NULL,
    "consumedAt" timestamp(3) with time zone,
    "grantId" text,
    uid text,
    "userCode" text,
    "environmentId" text DEFAULT 'default'::text NOT NULL
);

CREATE TABLE felix_idp."OrganizationGroup" (
    id text NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL,
    "organizationId" text NOT NULL,
    "externalId" text,
    "displayName" text NOT NULL,
    members text[] DEFAULT ARRAY[]::text[],
    role felix_idp."OrganizationRole" DEFAULT 'member'::felix_idp."OrganizationRole" NOT NULL
);

CREATE TABLE felix_idp."OrganizationIdentity" (
    id text NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL,
    "organizationId" text NOT NULL,
    "externalId" text NOT NULL,
    email text NOT NULL,
    name text,
    active boolean DEFAULT true NOT NULL,
    subject text NOT NULL
);

CREATE TABLE felix_idp."PasswordAccount" (
    id text NOT NULL,
    email text NOT NULL,
    "passwordHash" text,
    failures integer DEFAULT 0 NOT NULL,
    "lockedUntil" timestamp(3) with time zone,
    "authVersion" integer DEFAULT 0 NOT NULL,
    "disabledAt" timestamp(3) with time zone,
    "isAdmin" boolean DEFAULT false NOT NULL,
    "microsoftIdentity" text,
    "googleIdentity" text,
    "createdAt" timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP,
    "credentialId" text,
    "factorVersion" integer DEFAULT 0 NOT NULL,
    "lastStep" integer,
    passkey jsonb,
    "recoveryHashes" text[] DEFAULT ARRAY[]::text[],
    totp text,
    "environmentId" text DEFAULT 'default'::text NOT NULL,
    "firstName" character varying(100),
    "lastName" character varying(100),
    "externalId" character varying(64),
    metadata jsonb DEFAULT '{}'::jsonb NOT NULL
);

CREATE TABLE felix_idp."SamlCacheEntry" (
    id text NOT NULL,
    flow text NOT NULL,
    value text NOT NULL,
    "expiresAt" timestamp(3) with time zone NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL
);

CREATE TABLE felix_idp."ScopedApiKey" (
    "environmentId" text DEFAULT 'default'::text NOT NULL,
    id text NOT NULL,
    "clientId" text,
    "organizationId" text,
    "localAccountId" text,
    "externalAccountId" text,
    name character varying(100) NOT NULL,
    "tokenHash" character(64) NOT NULL,
    suffix character varying(4) NOT NULL,
    permissions text[] NOT NULL,
    "createdBy" text NOT NULL,
    "createdAt" timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "expiresAt" timestamp(3) with time zone,
    "lastUsedAt" timestamp(3) with time zone,
    "revokedAt" timestamp(3) with time zone,
    CONSTRAINT "ScopedApiKey_owner" CHECK (((num_nonnulls("clientId", "organizationId") = 1) AND (num_nonnulls("localAccountId", "externalAccountId") <= 1) AND (("organizationId" IS NOT NULL) OR (("localAccountId" IS NULL) AND ("externalAccountId" IS NULL)))))
);

CREATE TABLE felix_idp."SessionHistory" (
    "environmentId" text DEFAULT 'default'::text NOT NULL,
    subject text NOT NULL,
    "sessionHash" character(64) NOT NULL,
    "startedAt" timestamp(3) with time zone NOT NULL,
    "expiresAt" timestamp(3) with time zone NOT NULL,
    methods text[] NOT NULL,
    clients text[] NOT NULL,
    "organizationId" text,
    "ipAddress" character varying(45),
    "userAgent" character varying(512)
);

CREATE TABLE felix_idp."SmtpSettings" (
    id text NOT NULL,
    host text NOT NULL,
    port integer NOT NULL,
    username text NOT NULL,
    password text NOT NULL,
    "from" text NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL
);

CREATE TABLE felix_idp."UserInvitation" (
    id text NOT NULL,
    email text NOT NULL,
    "organizationId" text,
    "tokenHash" character(64) NOT NULL,
    "createdAt" timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "expiresAt" timestamp(3) with time zone NOT NULL,
    "acceptedAt" timestamp(3) with time zone,
    "revokedAt" timestamp(3) with time zone,
    "lastSentAt" timestamp(3) with time zone,
    "lastAttemptAt" timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    "environmentId" text DEFAULT 'default'::text NOT NULL,
    "clientId" text,
    role character varying(64) DEFAULT 'member'::character varying NOT NULL,
    CONSTRAINT "UserInvitation_role_check" CHECK ((((role)::text ~ '^[a-z][a-z0-9_-]{0,63}$'::text) AND (("organizationId" IS NOT NULL) OR ((role)::text = 'member'::text))))
);

CREATE TABLE felix_idp."UserMailEvent" (
    "environmentId" text DEFAULT 'default'::text NOT NULL,
    id text NOT NULL,
    subject text,
    recipient text NOT NULL,
    kind text NOT NULL,
    sent boolean NOT NULL,
    "createdAt" timestamp(3) with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

-- Primary keys
ALTER TABLE felix_idp."AdminSession"
    ADD CONSTRAINT "AdminSession_pkey" PRIMARY KEY ("tokenHash");

ALTER TABLE felix_idp."ApplicationSession"
    ADD CONSTRAINT "ApplicationSession_pkey" PRIMARY KEY ("environmentId", "clientId", "sessionUid");

ALTER TABLE felix_idp."AuditEvent"
    ADD CONSTRAINT "AuditEvent_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."ClientOrganization"
    ADD CONSTRAINT "ClientOrganization_pkey" PRIMARY KEY ("clientId", "organizationId");

ALTER TABLE felix_idp."ConsoleEnvironment"
    ADD CONSTRAINT "ConsoleEnvironment_pkey" PRIMARY KEY (issuer);

ALTER TABLE felix_idp."ConsoleEnvironment"
    ADD CONSTRAINT "ConsoleEnvironment_projectId_name_key" UNIQUE ("projectId", name);

ALTER TABLE felix_idp."ConsoleOrganization"
    ADD CONSTRAINT "ConsoleOrganization_name_key" UNIQUE (name);

ALTER TABLE felix_idp."ConsoleOrganization"
    ADD CONSTRAINT "ConsoleOrganization_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."ConsoleProject"
    ADD CONSTRAINT "ConsoleProject_organizationId_name_key" UNIQUE ("organizationId", name);

ALTER TABLE felix_idp."ConsoleProject"
    ADD CONSTRAINT "ConsoleProject_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."CustomRole"
    ADD CONSTRAINT "CustomRole_pkey" PRIMARY KEY ("organizationId", slug);

ALTER TABLE felix_idp."CustomerOrganizationExternalMember"
    ADD CONSTRAINT "CustomerOrganizationExternalMember_pkey" PRIMARY KEY ("organizationId", "accountId");

ALTER TABLE felix_idp."CustomerOrganizationMember"
    ADD CONSTRAINT "CustomerOrganizationMember_pkey" PRIMARY KEY ("organizationId", "accountId");

ALTER TABLE felix_idp."CustomerOrganization"
    ADD CONSTRAINT "CustomerOrganization_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."DashboardEmailCode"
    ADD CONSTRAINT "DashboardEmailCode_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."DashboardMember"
    ADD CONSTRAINT "DashboardMember_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."DashboardSession"
    ADD CONSTRAINT "DashboardSession_pkey" PRIMARY KEY ("tokenHash");

ALTER TABLE felix_idp."DirectoryUser"
    ADD CONSTRAINT "DirectoryUser_pkey" PRIMARY KEY ("accountId");

ALTER TABLE felix_idp."EmailLoginCode"
    ADD CONSTRAINT "EmailLoginCode_pkey" PRIMARY KEY ("environmentId", id);

ALTER TABLE felix_idp."EmailProviderSettings"
    ADD CONSTRAINT "EmailProviderSettings_pkey" PRIMARY KEY ("environmentId", id);

ALTER TABLE felix_idp."EnvironmentApiKey"
    ADD CONSTRAINT "EnvironmentApiKey_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."ExternalAccount"
    ADD CONSTRAINT "ExternalAccount_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."ExternalLogin"
    ADD CONSTRAINT "ExternalLogin_pkey" PRIMARY KEY (state);

ALTER TABLE felix_idp."GraphMailSettings"
    ADD CONSTRAINT "GraphMailSettings_pkey" PRIMARY KEY ("environmentId", id);

ALTER TABLE felix_idp."IpAllowlist"
    ADD CONSTRAINT "IpAllowlist_pkey" PRIMARY KEY ("environmentId", scope);

ALTER TABLE felix_idp."LoginMethod"
    ADD CONSTRAINT "LoginMethod_pkey" PRIMARY KEY ("environmentId", id);

ALTER TABLE felix_idp."ManagedEnvironment"
    ADD CONSTRAINT "ManagedEnvironment_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."OidcClient"
    ADD CONSTRAINT "OidcClient_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."OidcRecord"
    ADD CONSTRAINT "OidcRecord_pkey" PRIMARY KEY ("environmentId", kind, id);

ALTER TABLE felix_idp."OrganizationGroup"
    ADD CONSTRAINT "OrganizationGroup_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."OrganizationIdentity"
    ADD CONSTRAINT "OrganizationIdentity_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."PasswordAccount"
    ADD CONSTRAINT "PasswordAccount_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."SamlCacheEntry"
    ADD CONSTRAINT "SamlCacheEntry_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."ScopedApiKey"
    ADD CONSTRAINT "ScopedApiKey_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."SessionHistory"
    ADD CONSTRAINT "SessionHistory_pkey" PRIMARY KEY ("environmentId", subject, "startedAt", "sessionHash");

ALTER TABLE felix_idp."SmtpSettings"
    ADD CONSTRAINT "SmtpSettings_pkey" PRIMARY KEY ("environmentId", id);

ALTER TABLE felix_idp."UserInvitation"
    ADD CONSTRAINT "UserInvitation_pkey" PRIMARY KEY (id);

ALTER TABLE felix_idp."UserMailEvent"
    ADD CONSTRAINT "UserMailEvent_pkey" PRIMARY KEY (id);

-- Indexes
CREATE INDEX "AdminSession_accountId_idx" ON felix_idp."AdminSession" USING btree ("accountId");

CREATE INDEX "AdminSession_environmentId_idx" ON felix_idp."AdminSession" USING btree ("environmentId");

CREATE INDEX "AdminSession_expiresAt_idx" ON felix_idp."AdminSession" USING btree ("expiresAt");

CREATE INDEX "ApplicationSession_expiresAt_idx" ON felix_idp."ApplicationSession" USING btree ("expiresAt");

CREATE INDEX "AuditEvent_environmentId_actor_createdAt_idx" ON felix_idp."AuditEvent" USING btree ("environmentId", actor, "createdAt");

CREATE INDEX "AuditEvent_environmentId_createdAt_id_idx" ON felix_idp."AuditEvent" USING btree ("environmentId", "createdAt", id);

CREATE INDEX "ClientOrganization_environmentId_idx" ON felix_idp."ClientOrganization" USING btree ("environmentId");

CREATE INDEX "ClientOrganization_organizationId_idx" ON felix_idp."ClientOrganization" USING btree ("organizationId");

CREATE INDEX "CustomRole_environmentId_organizationId_idx" ON felix_idp."CustomRole" USING btree ("environmentId", "organizationId");

CREATE INDEX "CustomerOrganizationExternalMember_accountId_idx" ON felix_idp."CustomerOrganizationExternalMember" USING btree ("accountId");

CREATE INDEX "CustomerOrganizationExternalMember_environmentId_idx" ON felix_idp."CustomerOrganizationExternalMember" USING btree ("environmentId");

CREATE INDEX "CustomerOrganizationExternalMember_organizationId_customRol_idx" ON felix_idp."CustomerOrganizationExternalMember" USING btree ("organizationId", "customRoleSlug");

CREATE INDEX "CustomerOrganizationMember_accountId_idx" ON felix_idp."CustomerOrganizationMember" USING btree ("accountId");

CREATE INDEX "CustomerOrganizationMember_environmentId_idx" ON felix_idp."CustomerOrganizationMember" USING btree ("environmentId");

CREATE INDEX "CustomerOrganizationMember_organizationId_customRoleSlug_idx" ON felix_idp."CustomerOrganizationMember" USING btree ("organizationId", "customRoleSlug");

CREATE INDEX "CustomerOrganization_environmentId_createdAt_id_idx" ON felix_idp."CustomerOrganization" USING btree ("environmentId", "createdAt", id);

CREATE UNIQUE INDEX "CustomerOrganization_environmentId_externalId_key" ON felix_idp."CustomerOrganization" USING btree ("environmentId", "externalId");

CREATE UNIQUE INDEX "CustomerOrganization_environmentId_id_key" ON felix_idp."CustomerOrganization" USING btree ("environmentId", id);

CREATE UNIQUE INDEX "CustomerOrganization_originConnection_key" ON felix_idp."CustomerOrganization" USING btree ("originConnection");

CREATE INDEX "DashboardEmailCode_accountId_idx" ON felix_idp."DashboardEmailCode" USING btree ("accountId");

CREATE INDEX "DashboardEmailCode_expiresAt_idx" ON felix_idp."DashboardEmailCode" USING btree ("expiresAt");

CREATE UNIQUE INDEX "DashboardMember_credentialId_key" ON felix_idp."DashboardMember" USING btree ("credentialId");

CREATE UNIQUE INDEX "DashboardMember_email_key" ON felix_idp."DashboardMember" USING btree (email);

CREATE UNIQUE INDEX "DashboardMember_googleIdentity_key" ON felix_idp."DashboardMember" USING btree ("googleIdentity");

CREATE UNIQUE INDEX "DashboardMember_microsoftIdentity_key" ON felix_idp."DashboardMember" USING btree ("microsoftIdentity");

CREATE INDEX "DashboardSession_expiresAt_idx" ON felix_idp."DashboardSession" USING btree ("expiresAt");

CREATE INDEX "DashboardSession_memberId_idx" ON felix_idp."DashboardSession" USING btree ("memberId");

CREATE UNIQUE INDEX "DashboardSession_sessionId_key" ON felix_idp."DashboardSession" USING btree ("sessionId");

CREATE UNIQUE INDEX "DirectoryUser_environmentId_accountId_key" ON felix_idp."DirectoryUser" USING btree ("environmentId", "accountId");

CREATE UNIQUE INDEX "DirectoryUser_environmentId_externalId_key" ON felix_idp."DirectoryUser" USING btree ("environmentId", "externalId");

CREATE INDEX "EmailLoginCode_expiresAt_idx" ON felix_idp."EmailLoginCode" USING btree ("expiresAt");

CREATE UNIQUE INDEX "EmailProviderSettings_environmentId_activeSlot_key" ON felix_idp."EmailProviderSettings" USING btree ("environmentId", "activeSlot");

CREATE INDEX "EnvironmentApiKey_environmentId_createdAt_id_idx" ON felix_idp."EnvironmentApiKey" USING btree ("environmentId", "createdAt", id);

CREATE UNIQUE INDEX "EnvironmentApiKey_tokenHash_key" ON felix_idp."EnvironmentApiKey" USING btree ("tokenHash");

CREATE UNIQUE INDEX "ExternalAccount_environmentId_credentialId_key" ON felix_idp."ExternalAccount" USING btree ("environmentId", "credentialId");

CREATE UNIQUE INDEX "ExternalAccount_environmentId_externalId_key" ON felix_idp."ExternalAccount" USING btree ("environmentId", "externalId");

CREATE UNIQUE INDEX "ExternalAccount_environmentId_id_key" ON felix_idp."ExternalAccount" USING btree ("environmentId", id);

CREATE INDEX "ExternalLogin_environmentId_idx" ON felix_idp."ExternalLogin" USING btree ("environmentId");

CREATE INDEX "ExternalLogin_expiresAt_idx" ON felix_idp."ExternalLogin" USING btree ("expiresAt");

CREATE UNIQUE INDEX "ManagedEnvironment_clientId_key" ON felix_idp."ManagedEnvironment" USING btree ("clientId");

CREATE UNIQUE INDEX "ManagedEnvironment_projectId_name_key" ON felix_idp."ManagedEnvironment" USING btree ("projectId", name);

CREATE UNIQUE INDEX "OidcClient_environmentId_id_key" ON felix_idp."OidcClient" USING btree ("environmentId", id);

CREATE INDEX "OidcRecord_environmentId_kind_grantId_idx" ON felix_idp."OidcRecord" USING btree ("environmentId", kind, "grantId");

CREATE INDEX "OidcRecord_environmentId_kind_uid_idx" ON felix_idp."OidcRecord" USING btree ("environmentId", kind, uid);

CREATE INDEX "OidcRecord_environmentId_kind_userCode_idx" ON felix_idp."OidcRecord" USING btree ("environmentId", kind, "userCode");

CREATE INDEX "OidcRecord_expiresAt_idx" ON felix_idp."OidcRecord" USING btree ("expiresAt");

CREATE UNIQUE INDEX "OrganizationGroup_organizationId_displayName_key" ON felix_idp."OrganizationGroup" USING btree ("organizationId", "displayName");

CREATE UNIQUE INDEX "OrganizationGroup_organizationId_externalId_key" ON felix_idp."OrganizationGroup" USING btree ("organizationId", "externalId");

CREATE UNIQUE INDEX "OrganizationIdentity_organizationId_email_key" ON felix_idp."OrganizationIdentity" USING btree ("organizationId", email);

CREATE UNIQUE INDEX "OrganizationIdentity_organizationId_externalId_key" ON felix_idp."OrganizationIdentity" USING btree ("organizationId", "externalId");

CREATE UNIQUE INDEX "OrganizationIdentity_subject_key" ON felix_idp."OrganizationIdentity" USING btree (subject);

CREATE UNIQUE INDEX "PasswordAccount_environmentId_credentialId_key" ON felix_idp."PasswordAccount" USING btree ("environmentId", "credentialId");

CREATE UNIQUE INDEX "PasswordAccount_environmentId_email_key" ON felix_idp."PasswordAccount" USING btree ("environmentId", email);

CREATE UNIQUE INDEX "PasswordAccount_environmentId_externalId_key" ON felix_idp."PasswordAccount" USING btree ("environmentId", "externalId");

CREATE UNIQUE INDEX "PasswordAccount_environmentId_googleIdentity_key" ON felix_idp."PasswordAccount" USING btree ("environmentId", "googleIdentity");

CREATE UNIQUE INDEX "PasswordAccount_environmentId_id_key" ON felix_idp."PasswordAccount" USING btree ("environmentId", id);

CREATE UNIQUE INDEX "PasswordAccount_environmentId_microsoftIdentity_key" ON felix_idp."PasswordAccount" USING btree ("environmentId", "microsoftIdentity");

CREATE INDEX "SamlCacheEntry_environmentId_idx" ON felix_idp."SamlCacheEntry" USING btree ("environmentId");

CREATE INDEX "SamlCacheEntry_flow_expiresAt_idx" ON felix_idp."SamlCacheEntry" USING btree (flow, "expiresAt");

CREATE INDEX "ScopedApiKey_environmentId_clientId_createdAt_idx" ON felix_idp."ScopedApiKey" USING btree ("environmentId", "clientId", "createdAt");

CREATE INDEX "ScopedApiKey_environmentId_organizationId_createdAt_idx" ON felix_idp."ScopedApiKey" USING btree ("environmentId", "organizationId", "createdAt");

CREATE INDEX "ScopedApiKey_externalAccountId_organizationId_idx" ON felix_idp."ScopedApiKey" USING btree ("externalAccountId", "organizationId");

CREATE INDEX "ScopedApiKey_localAccountId_organizationId_idx" ON felix_idp."ScopedApiKey" USING btree ("localAccountId", "organizationId");

CREATE UNIQUE INDEX "ScopedApiKey_tokenHash_key" ON felix_idp."ScopedApiKey" USING btree ("tokenHash");

CREATE INDEX "SessionHistory_expiresAt_idx" ON felix_idp."SessionHistory" USING btree ("expiresAt");

CREATE INDEX "UserInvitation_environmentId_clientId_idx" ON felix_idp."UserInvitation" USING btree ("environmentId", "clientId");

CREATE INDEX "UserInvitation_environmentId_createdAt_id_idx" ON felix_idp."UserInvitation" USING btree ("environmentId", "createdAt", id);

CREATE INDEX "UserInvitation_environmentId_email_organizationId_idx" ON felix_idp."UserInvitation" USING btree ("environmentId", email, "organizationId");

CREATE UNIQUE INDEX "UserInvitation_tokenHash_key" ON felix_idp."UserInvitation" USING btree ("tokenHash");

CREATE INDEX "UserMailEvent_environmentId_recipient_createdAt_idx" ON felix_idp."UserMailEvent" USING btree ("environmentId", recipient, "createdAt");

CREATE INDEX "UserMailEvent_environmentId_subject_createdAt_idx" ON felix_idp."UserMailEvent" USING btree ("environmentId", subject, "createdAt");

-- Foreign keys
ALTER TABLE felix_idp."AdminSession"
    ADD CONSTRAINT "AdminSession_environmentId_accountId_fkey" FOREIGN KEY ("environmentId", "accountId") REFERENCES felix_idp."PasswordAccount"("environmentId", id) ON DELETE CASCADE;

ALTER TABLE felix_idp."AdminSession"
    ADD CONSTRAINT "AdminSession_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."ApplicationSession"
    ADD CONSTRAINT "ApplicationSession_environmentId_clientId_fkey" FOREIGN KEY ("environmentId", "clientId") REFERENCES felix_idp."OidcClient"("environmentId", id) ON DELETE CASCADE;

ALTER TABLE felix_idp."AuditEvent"
    ADD CONSTRAINT "AuditEvent_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."ClientOrganization"
    ADD CONSTRAINT "ClientOrganization_environmentId_clientId_fkey" FOREIGN KEY ("environmentId", "clientId") REFERENCES felix_idp."OidcClient"("environmentId", id) ON DELETE CASCADE;

ALTER TABLE felix_idp."ClientOrganization"
    ADD CONSTRAINT "ClientOrganization_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."ClientOrganization"
    ADD CONSTRAINT "ClientOrganization_environmentId_organizationId_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES felix_idp."CustomerOrganization"("environmentId", id) ON DELETE CASCADE;

ALTER TABLE felix_idp."ConsoleEnvironment"
    ADD CONSTRAINT "ConsoleEnvironment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES felix_idp."ConsoleProject"(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE felix_idp."ConsoleProject"
    ADD CONSTRAINT "ConsoleProject_organizationId_fkey" FOREIGN KEY ("organizationId") REFERENCES felix_idp."ConsoleOrganization"(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE felix_idp."CustomRole"
    ADD CONSTRAINT "CustomRole_environmentId_organizationId_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES felix_idp."CustomerOrganization"("environmentId", id) ON DELETE CASCADE;

ALTER TABLE felix_idp."CustomerOrganizationExternalMember"
    ADD CONSTRAINT "CustomerOrganizationExternalMember_environmentId_accountId_fkey" FOREIGN KEY ("environmentId", "accountId") REFERENCES felix_idp."ExternalAccount"("environmentId", id) ON DELETE CASCADE;

ALTER TABLE felix_idp."CustomerOrganizationExternalMember"
    ADD CONSTRAINT "CustomerOrganizationExternalMember_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."CustomerOrganizationExternalMember"
    ADD CONSTRAINT "CustomerOrganizationExternalMember_environmentId_organizat_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES felix_idp."CustomerOrganization"("environmentId", id) ON DELETE CASCADE;

ALTER TABLE felix_idp."CustomerOrganizationExternalMember"
    ADD CONSTRAINT "CustomerOrganizationExternalMember_organizationId_customRo_fkey" FOREIGN KEY ("organizationId", "customRoleSlug") REFERENCES felix_idp."CustomRole"("organizationId", slug) ON DELETE RESTRICT;

ALTER TABLE felix_idp."CustomerOrganizationMember"
    ADD CONSTRAINT "CustomerOrganizationMember_environmentId_accountId_fkey" FOREIGN KEY ("environmentId", "accountId") REFERENCES felix_idp."PasswordAccount"("environmentId", id) ON DELETE CASCADE;

ALTER TABLE felix_idp."CustomerOrganizationMember"
    ADD CONSTRAINT "CustomerOrganizationMember_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."CustomerOrganizationMember"
    ADD CONSTRAINT "CustomerOrganizationMember_environmentId_organizationId_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES felix_idp."CustomerOrganization"("environmentId", id) ON DELETE CASCADE;

ALTER TABLE felix_idp."CustomerOrganizationMember"
    ADD CONSTRAINT "CustomerOrganizationMember_organizationId_customRoleSlug_fkey" FOREIGN KEY ("organizationId", "customRoleSlug") REFERENCES felix_idp."CustomRole"("organizationId", slug) ON DELETE RESTRICT;

ALTER TABLE felix_idp."CustomerOrganization"
    ADD CONSTRAINT "CustomerOrganization_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."DashboardEmailCode"
    ADD CONSTRAINT "DashboardEmailCode_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES felix_idp."DashboardMember"(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE felix_idp."DashboardSession"
    ADD CONSTRAINT "DashboardSession_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES felix_idp."DashboardMember"(id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE felix_idp."DirectoryUser"
    ADD CONSTRAINT "DirectoryUser_environmentId_accountId_fkey" FOREIGN KEY ("environmentId", "accountId") REFERENCES felix_idp."PasswordAccount"("environmentId", id) ON DELETE CASCADE;

ALTER TABLE felix_idp."DirectoryUser"
    ADD CONSTRAINT "DirectoryUser_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."EmailLoginCode"
    ADD CONSTRAINT "EmailLoginCode_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."EmailProviderSettings"
    ADD CONSTRAINT "EmailProviderSettings_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."EnvironmentApiKey"
    ADD CONSTRAINT "EnvironmentApiKey_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."ExternalAccount"
    ADD CONSTRAINT "ExternalAccount_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."ExternalLogin"
    ADD CONSTRAINT "ExternalLogin_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."GraphMailSettings"
    ADD CONSTRAINT "GraphMailSettings_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."IpAllowlist"
    ADD CONSTRAINT "IpAllowlist_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."LoginMethod"
    ADD CONSTRAINT "LoginMethod_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."ManagedEnvironment"
    ADD CONSTRAINT "ManagedEnvironment_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES felix_idp."ConsoleProject"(id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE felix_idp."OidcClient"
    ADD CONSTRAINT "OidcClient_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."OidcRecord"
    ADD CONSTRAINT "OidcRecord_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."OrganizationGroup"
    ADD CONSTRAINT "OrganizationGroup_environmentId_organizationId_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES felix_idp."CustomerOrganization"("environmentId", id) ON UPDATE CASCADE ON DELETE CASCADE;

ALTER TABLE felix_idp."OrganizationIdentity"
    ADD CONSTRAINT "OrganizationIdentity_environmentId_organizationId_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES felix_idp."CustomerOrganization"("environmentId", id) ON UPDATE CASCADE ON DELETE RESTRICT;

ALTER TABLE felix_idp."PasswordAccount"
    ADD CONSTRAINT "PasswordAccount_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."SamlCacheEntry"
    ADD CONSTRAINT "SamlCacheEntry_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."ScopedApiKey"
    ADD CONSTRAINT "ScopedApiKey_environmentId_clientId_fkey" FOREIGN KEY ("environmentId", "clientId") REFERENCES felix_idp."OidcClient"("environmentId", id) ON DELETE CASCADE;

ALTER TABLE felix_idp."ScopedApiKey"
    ADD CONSTRAINT "ScopedApiKey_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."ScopedApiKey"
    ADD CONSTRAINT "ScopedApiKey_environmentId_organizationId_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES felix_idp."CustomerOrganization"("environmentId", id) ON DELETE CASCADE;

ALTER TABLE felix_idp."ScopedApiKey"
    ADD CONSTRAINT "ScopedApiKey_organizationId_externalAccountId_fkey" FOREIGN KEY ("organizationId", "externalAccountId") REFERENCES felix_idp."CustomerOrganizationExternalMember"("organizationId", "accountId") ON DELETE CASCADE;

ALTER TABLE felix_idp."ScopedApiKey"
    ADD CONSTRAINT "ScopedApiKey_organizationId_localAccountId_fkey" FOREIGN KEY ("organizationId", "localAccountId") REFERENCES felix_idp."CustomerOrganizationMember"("organizationId", "accountId") ON DELETE CASCADE;

ALTER TABLE felix_idp."SessionHistory"
    ADD CONSTRAINT "SessionHistory_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE CASCADE;

ALTER TABLE felix_idp."SmtpSettings"
    ADD CONSTRAINT "SmtpSettings_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."UserInvitation"
    ADD CONSTRAINT "UserInvitation_environmentId_clientId_fkey" FOREIGN KEY ("environmentId", "clientId") REFERENCES felix_idp."OidcClient"("environmentId", id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."UserInvitation"
    ADD CONSTRAINT "UserInvitation_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."UserInvitation"
    ADD CONSTRAINT "UserInvitation_environmentId_organizationId_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES felix_idp."CustomerOrganization"("environmentId", id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."UserMailEvent"
    ADD CONSTRAINT "UserMailEvent_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES felix_idp."ManagedEnvironment"(id) ON DELETE RESTRICT;

ALTER TABLE felix_idp."SessionHistory" ENABLE ROW LEVEL SECURITY;

INSERT INTO "felix_idp"."ManagedEnvironment" ("id", "name", "kind")
VALUES ('default', 'Production', 'production');

-- Restrict tables even when default privileges grant access to client roles.
DO $permissions$
DECLARE
  resource text;
  role_name text;
  app_role record;
BEGIN
  FOREACH resource IN ARRAY ARRAY[
    'DashboardMember', 'DashboardSession', 'DashboardEmailCode', 'ManagedEnvironment',
    'OrganizationIdentity', 'OrganizationGroup', 'CustomRole', 'ScopedApiKey',
    'UserMailEvent', 'ApplicationSession', 'SessionHistory'
  ] LOOP
    EXECUTE format('REVOKE ALL ON felix_idp.%I FROM PUBLIC', resource);
    FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
      EXECUTE format('REVOKE ALL ON felix_idp.%I FROM %I', resource, role_name);
    END LOOP;
  END LOOP;

  IF EXISTS (
    SELECT FROM pg_roles WHERE rolname = 'felix_idp_prod_mode'
      AND has_schema_privilege(oid, 'felix_idp', 'USAGE')
  ) THEN
    GRANT SELECT, INSERT, UPDATE ON felix_idp."ManagedEnvironment" TO felix_idp_prod_mode;
  END IF;

  -- Only extend existing IdP writers. Never grant schema access to a new role.
  FOR app_role IN
    SELECT oid, rolname FROM pg_roles
    WHERE rolname IN ('felix_idp_prod_mode', 'felix_idp_stg')
      AND has_table_privilege(oid, 'felix_idp."OidcClient"', 'UPDATE')
  LOOP
    EXECUTE format(
      'GRANT SELECT, INSERT, UPDATE, DELETE ON felix_idp."CustomRole", felix_idp."ScopedApiKey",
       felix_idp."UserMailEvent", felix_idp."ApplicationSession", felix_idp."SessionHistory" TO %I',
      app_role.rolname);
    EXECUTE format('CREATE POLICY %I ON felix_idp."SessionHistory" TO %I USING (true) WITH CHECK (true)',
                   app_role.rolname, app_role.rolname);

    IF has_table_privilege(app_role.oid, 'felix_idp."CustomerOrganization"', 'INSERT') THEN
      IF app_role.rolname = 'felix_idp_prod_mode' THEN
        GRANT SELECT, INSERT, UPDATE, DELETE ON felix_idp."OrganizationIdentity",
          felix_idp."OrganizationGroup" TO felix_idp_prod_mode;
      END IF;
      EXECUTE format(
        'GRANT UPDATE ("name", "externalId", "domains", "metadata", "networks", "requireMfa",
                       "requireSso", "jitEnabled", "entraTenant", "signingCertificate",
                       "directoryHash", "directoryUpdatedAt"), DELETE
           ON "felix_idp"."CustomerOrganization" TO %I', app_role.rolname);
    END IF;

    IF has_table_privilege(app_role.oid, 'felix_idp."CustomerOrganizationExternalMember"', 'INSERT') THEN
      EXECUTE format(
        'GRANT UPDATE ("role", "customRoleSlug", "inactiveAt")
           ON "felix_idp"."CustomerOrganizationExternalMember" TO %I', app_role.rolname);
    END IF;
  END LOOP;
END
$permissions$;
COMMIT;
