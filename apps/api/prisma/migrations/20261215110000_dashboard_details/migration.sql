BEGIN;
SET LOCAL lock_timeout = '5s';

ALTER TABLE "aiquis_idp"."CustomerOrganization" ADD COLUMN "metadata" JSONB NOT NULL DEFAULT '{}';

ALTER TABLE "aiquis_idp"."OidcClient" ADD COLUMN "createdAt" TIMESTAMP(3), ADD COLUMN "draft" BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE "aiquis_idp"."OidcClient" ALTER COLUMN "createdAt" SET DEFAULT CURRENT_TIMESTAMP;
-- Keep the timestamp unknown for bootstrapped clients with no creation event.
UPDATE "aiquis_idp"."OidcClient" AS c
SET "createdAt" = (
  SELECT MIN(a."createdAt") FROM "aiquis_idp"."AuditEvent" AS a
  WHERE a."environmentId" = c."environmentId" AND a."action" = 'client.created' AND a."target" = c."id"
);

ALTER TABLE "aiquis_idp"."PasswordAccount"
  ADD COLUMN "firstName" VARCHAR(100),
  ADD COLUMN "lastName" VARCHAR(100),
  ADD COLUMN "externalId" VARCHAR(64),
  ADD COLUMN "metadata" JSONB NOT NULL DEFAULT '{}';
CREATE UNIQUE INDEX "PasswordAccount_environmentId_externalId_key" ON "aiquis_idp"."PasswordAccount"("environmentId", "externalId");

ALTER TABLE "aiquis_idp"."ExternalAccount"
  ADD COLUMN "firstName" VARCHAR(100),
  ADD COLUMN "lastName" VARCHAR(100),
  ADD COLUMN "externalId" VARCHAR(64),
  ADD COLUMN "metadata" JSONB NOT NULL DEFAULT '{}';
CREATE UNIQUE INDEX "ExternalAccount_environmentId_externalId_key" ON "aiquis_idp"."ExternalAccount"("environmentId", "externalId");

COMMIT;
