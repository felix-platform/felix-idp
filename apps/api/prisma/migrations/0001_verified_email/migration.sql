BEGIN;
SET LOCAL lock_timeout = '8s';

ALTER TABLE "felix_idp"."PasswordAccount"
    ADD COLUMN "emailVerified" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "felix_idp"."ExternalAccount"
    ADD COLUMN "emailVerified" BOOLEAN NOT NULL DEFAULT false;

COMMIT;
