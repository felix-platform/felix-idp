BEGIN;
-- AlterTable
ALTER TABLE "felix_idp"."CustomerOrganization" ADD COLUMN     "directoryHash" TEXT,
ADD COLUMN     "directoryUpdatedAt" TIMESTAMP(3),
ADD COLUMN     "entraTenant" TEXT,
ADD COLUMN     "signingCertificate" TEXT;

-- CreateTable
CREATE TABLE "felix_idp"."OrganizationIdentity" (
    "id" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL DEFAULT 'default',
    "organizationId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "subject" TEXT NOT NULL,

    CONSTRAINT "OrganizationIdentity_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "felix_idp"."OrganizationGroup" (
    "id" TEXT NOT NULL,
    "environmentId" TEXT NOT NULL DEFAULT 'default',
    "organizationId" TEXT NOT NULL,
    "externalId" TEXT,
    "displayName" TEXT NOT NULL,
    "members" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "role" "felix_idp"."OrganizationRole" NOT NULL DEFAULT 'member',

    CONSTRAINT "OrganizationGroup_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationIdentity_subject_key" ON "felix_idp"."OrganizationIdentity"("subject");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationIdentity_organizationId_externalId_key" ON "felix_idp"."OrganizationIdentity"("organizationId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationIdentity_organizationId_email_key" ON "felix_idp"."OrganizationIdentity"("organizationId", "email");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationGroup_organizationId_externalId_key" ON "felix_idp"."OrganizationGroup"("organizationId", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "OrganizationGroup_organizationId_displayName_key" ON "felix_idp"."OrganizationGroup"("organizationId", "displayName");

-- AddForeignKey
ALTER TABLE "felix_idp"."OrganizationIdentity" ADD CONSTRAINT "OrganizationIdentity_environmentId_organizationId_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES "felix_idp"."CustomerOrganization"("environmentId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "felix_idp"."OrganizationGroup" ADD CONSTRAINT "OrganizationGroup_environmentId_organizationId_fkey" FOREIGN KEY ("environmentId", "organizationId") REFERENCES "felix_idp"."CustomerOrganization"("environmentId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

REVOKE ALL ON "felix_idp"."OrganizationIdentity" FROM PUBLIC;
DO $permissions$
DECLARE
    role_name text;
BEGIN
    FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
        EXECUTE format('REVOKE ALL ON "felix_idp"."OrganizationIdentity" FROM %I', role_name);
    END LOOP;
    FOR role_name IN SELECT rolname FROM pg_roles
        WHERE rolname IN ('felix_idp_prod_mode', 'erpboost_idp_stg')
        AND has_table_privilege(oid, 'felix_idp."WebhookDelivery"', 'UPDATE')
    LOOP
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON "felix_idp"."OrganizationIdentity" TO %I', role_name);
    END LOOP;
END
$permissions$;
REVOKE ALL ON "felix_idp"."OrganizationGroup" FROM PUBLIC;
DO $permissions$
DECLARE
    role_name text;
BEGIN
    FOR role_name IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
        EXECUTE format('REVOKE ALL ON "felix_idp"."OrganizationGroup" FROM %I', role_name);
    END LOOP;
    FOR role_name IN SELECT rolname FROM pg_roles
        WHERE rolname IN ('felix_idp_prod_mode', 'erpboost_idp_stg')
        AND has_table_privilege(oid, 'felix_idp."WebhookDelivery"', 'UPDATE')
    LOOP
        EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON "felix_idp"."OrganizationGroup" TO %I', role_name);
    END LOOP;
END
$permissions$;
COMMIT;
