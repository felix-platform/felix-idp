BEGIN;
SET LOCAL lock_timeout = '5s';

-- Older installations allowed organization creation but not subsequent edits.
-- Only extend existing IdP writers. Never grant schema access to a new role.
DO $permissions$
DECLARE
  app_role record;
BEGIN
  FOR app_role IN
    SELECT oid, rolname FROM pg_roles
    WHERE rolname IN ('aiquis_idp_prod_mode', 'erpboost_idp_stg', 'aiquis_idp_stg')
      AND has_table_privilege(oid, 'aiquis_idp."OidcClient"', 'UPDATE')
  LOOP
    IF has_table_privilege(app_role.oid, 'aiquis_idp."CustomerOrganization"', 'INSERT') THEN
      EXECUTE format(
        'GRANT UPDATE ("name", "externalId", "domains", "metadata", "networks", "requireMfa",
                       "requireSso", "jitEnabled", "entraTenant", "signingCertificate",
                       "directoryHash", "directoryUpdatedAt"), DELETE
           ON "aiquis_idp"."CustomerOrganization" TO %I', app_role.rolname);
    END IF;

    IF has_table_privilege(app_role.oid, 'aiquis_idp."CustomerOrganizationExternalMember"', 'INSERT') THEN
      EXECUTE format(
        'GRANT UPDATE ("role", "customRoleSlug", "inactiveAt")
           ON "aiquis_idp"."CustomerOrganizationExternalMember" TO %I', app_role.rolname);
    END IF;
  END LOOP;
END
$permissions$;
COMMIT;
