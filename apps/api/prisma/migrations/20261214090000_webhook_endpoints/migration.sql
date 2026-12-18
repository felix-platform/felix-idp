BEGIN;
-- AlterTable
ALTER TABLE "aiquis_idp"."WebhookDelivery" ADD COLUMN     "deliveredAt" TIMESTAMP(3),
ADD COLUMN     "durationMs" INTEGER,
ADD COLUMN     "lastAttemptAt" TIMESTAMP(3),
ADD COLUMN     "status" INTEGER;

-- CreateTable
CREATE TABLE "aiquis_idp"."WebhookEndpoint" (
    "environmentId" TEXT NOT NULL DEFAULT 'default',
    "id" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "events" TEXT[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookEndpoint_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEndpoint_environmentId_url_key" ON "aiquis_idp"."WebhookEndpoint"("environmentId", "url");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEndpoint_environmentId_destination_key" ON "aiquis_idp"."WebhookEndpoint"("environmentId", "destination");

-- CreateIndex
CREATE INDEX "WebhookDelivery_nextAttempt_idx" ON "aiquis_idp"."WebhookDelivery"("nextAttempt");

-- CreateIndex
CREATE INDEX "WebhookDelivery_environmentId_destination_createdAt_idx" ON "aiquis_idp"."WebhookDelivery"("environmentId", "destination", "createdAt");

-- AddForeignKey
ALTER TABLE "aiquis_idp"."WebhookEndpoint" ADD CONSTRAINT "WebhookEndpoint_environmentId_fkey" FOREIGN KEY ("environmentId") REFERENCES "aiquis_idp"."ManagedEnvironment"("id") ON DELETE RESTRICT ON UPDATE NO ACTION;

REVOKE ALL ON "aiquis_idp"."WebhookEndpoint" FROM PUBLIC;
DO $permissions$
DECLARE
    role_name text;
BEGIN
    FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
        EXECUTE format('REVOKE ALL ON "aiquis_idp"."WebhookEndpoint" FROM %I', role_name);
    END LOOP;
    FOR role_name IN SELECT rolname FROM pg_roles
        WHERE rolname IN ('aiquis_idp_prod_mode', 'erpboost_idp_stg')
        AND has_table_privilege(oid, 'aiquis_idp."WebhookDelivery"', 'UPDATE')
    LOOP
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON "aiquis_idp"."WebhookEndpoint" TO %I', role_name);
    END LOOP;
END
$permissions$;
COMMIT;
