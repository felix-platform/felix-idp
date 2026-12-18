BEGIN;
SET LOCAL lock_timeout = '5s';

-- Existing invitations continue to add ordinary members.
ALTER TABLE "aiquis_idp"."UserInvitation" ADD COLUMN "role" VARCHAR(64) NOT NULL DEFAULT 'member',
  ADD CONSTRAINT "UserInvitation_role_check" CHECK ("role" ~ '^[a-z][a-z0-9_-]{0,63}$' AND ("organizationId" IS NOT NULL OR "role" = 'member'));

-- The actual join date of pre-existing members is unknown.
ALTER TABLE "aiquis_idp"."CustomerOrganizationMember" ADD COLUMN "joinedAt" TIMESTAMPTZ(3);
ALTER TABLE "aiquis_idp"."CustomerOrganizationMember" ALTER COLUMN "joinedAt" SET DEFAULT CURRENT_TIMESTAMP;
ALTER TABLE "aiquis_idp"."CustomerOrganizationExternalMember" ADD COLUMN "joinedAt" TIMESTAMPTZ(3);
ALTER TABLE "aiquis_idp"."CustomerOrganizationExternalMember" ALTER COLUMN "joinedAt" SET DEFAULT CURRENT_TIMESTAMP;

CREATE TABLE "aiquis_idp"."SessionHistory" (
  "environmentId" TEXT NOT NULL DEFAULT 'default',
  "subject" TEXT NOT NULL,
  "sessionHash" CHAR(64) NOT NULL,
  "startedAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "methods" TEXT[] NOT NULL,
  "clients" TEXT[] NOT NULL,
  "organizationId" TEXT,
  "ipAddress" VARCHAR(45),
  "userAgent" VARCHAR(512),
  CONSTRAINT "SessionHistory_pkey" PRIMARY KEY ("environmentId", "subject", "startedAt", "sessionHash"),
  CONSTRAINT "SessionHistory_environmentId_fkey" FOREIGN KEY ("environmentId")
    REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE CASCADE ON UPDATE NO ACTION
);
CREATE INDEX "SessionHistory_expiresAt_idx" ON "aiquis_idp"."SessionHistory" ("expiresAt");
ALTER TABLE "aiquis_idp"."SessionHistory" ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON "aiquis_idp"."SessionHistory" FROM PUBLIC;
DO $permissions$
DECLARE
  role_name text;
BEGIN
  FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
    EXECUTE format('REVOKE ALL ON "aiquis_idp"."SessionHistory" FROM %I', role_name);
  END LOOP;
  -- Only the server roles already authorized to maintain this IdP database.
  FOR role_name IN SELECT rolname FROM pg_roles
    WHERE rolname IN ('aiquis_idp_prod_mode', 'erpboost_idp_stg', 'aiquis_idp_stg')
      AND has_table_privilege(oid, 'aiquis_idp."OidcClient"', 'UPDATE')
  LOOP
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON "aiquis_idp"."SessionHistory" TO %I', role_name);
    EXECUTE format('CREATE POLICY %I ON "aiquis_idp"."SessionHistory" TO %I USING (true) WITH CHECK (true)', role_name, role_name);
  END LOOP;
END
$permissions$;
COMMIT;
