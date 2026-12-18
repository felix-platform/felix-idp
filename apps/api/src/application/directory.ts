import { createHash, randomBytes } from "node:crypto";
import type { Input, Mutation, Session } from "./admin.ts";
import { fail } from "./admin-error.ts";
import { issuerId } from "../domain/issuer.ts";
import { readSamlConfig } from "../infrastructure/auth/saml.ts";
import type { Transaction } from "../infrastructure/db/environment.ts";
import { revokeAccountAccess } from "../infrastructure/db/accounts.ts";

export const hashToken = (value: string) => createHash("sha256").update(value).digest("hex");

export function connection(issuer: URL, id: string, tenant: string, certificate: string, origin = false) {
  const config = readSamlConfig({
    IDP_SAML_ENTRA_TENANT_ID: tenant, IDP_SAML_CERTIFICATE: certificate,
    IDP_SAML_ENTITY_ID: `https://sts.windows.net/${tenant}/`,
    IDP_SAML_SSO_URL: `https://login.microsoftonline.com/${tenant}/saml2`,
  }, issuer)!;
  if (origin) return config;
  const entity = issuerId(issuer) + "/sso/" + id;
  return { ...config, issuer: entity, audience: entity, callbackUrl: issuerId(issuer) + "/sign-in/saml/callback" };
}

export async function reconcile(tx: Transaction, organizationId: string, members: string[]) {
  if (!members.length) return;
  const groups = await tx.organizationGroup.findMany({ where: { organizationId, role: "admin" } });
  const admins = new Set(groups.flatMap(g => g.members));
  const users = await tx.organizationIdentity.findMany({ where: { organizationId, id: { in: members } } });
  for (const user of users) {
    const accountId = user.subject;
    const where = { organizationId_accountId: { organizationId, accountId } };
    const previous = await tx.customerOrganizationExternalMember.findUnique({ where });
    const role = admins.has(user.id) ? "admin" : "member";
    if (!user.active && previous) await tx.customerOrganizationExternalMember.delete({ where });
    else if (user.active && previous?.role !== role && !previous?.customRoleSlug) await tx.customerOrganizationExternalMember.upsert({
      where, create: { organizationId, accountId, role }, update: { role },
    });
    else continue;
    await revokeAccountAccess(tx, accountId);
  }
}

export function directoryActions(mutate: Mutation, issuer: URL) {
  return (session: Session, id: string, action: string, input: Input = {}) => mutate(session, async (ops, actor) => {
    if (actor.role !== "admin") fail("environment_access_denied");
    const tx = ops.directory;
    const organization = await tx.customerOrganization.findUnique({ where: { id } });
    if (!organization) fail("organization_not_found");
    const base = organization.originConnection ? issuer.origin : issuerId(issuer);
    const where = { organizationId: id };
    if (action === "list") return {
      origin: !!organization.originConnection, url: organization.originConnection ? base + "/scim/v2" : base + "/scim/v2/directories/" + id, enabled: !!organization.directoryHash,
      lastSync: organization.directoryUpdatedAt, tenant: organization.entraTenant, sso: !!organization.signingCertificate,
      entity: organization.originConnection ? base : base + "/sso/" + id, callback: base + "/sign-in/saml/callback",
      users: await tx.organizationIdentity.findMany({ where, orderBy: { email: "asc" }, select: { id: true, email: true, name: true, active: true } }),
      groups: await tx.organizationGroup.findMany({ where, orderBy: { displayName: "asc" }, select: { id: true, displayName: true, members: true, role: true } }),
    };
    let token;
    if (action === "issue" || action === "revoke") {
      token = action === "issue" ? randomBytes(32).toString("base64url") : undefined;
      await tx.customerOrganization.update({ where: { id }, data: { directoryHash: token ? hashToken(token) : null } });
    } else if (action === "sso") {
      const tenant = String(input.tenant ?? "").trim().toLowerCase();
      if (organization.entraTenant && tenant !== organization.entraTenant) fail("invalid_input");
      let certificate = null;
      if (input.enabled === true) {
        try { certificate = connection(issuer, id, tenant, String(input.certificate || organization.signingCertificate || "")).idpCert; }
        catch { fail("invalid_input"); }
      } else if (input.enabled !== false || !organization.entraTenant) fail("invalid_input");
      if (!certificate && organization.requireSso) fail("sso_required");
      await tx.customerOrganization.update({ where: { id, entraTenant: organization.entraTenant },
        data: { entraTenant: tenant, signingCertificate: certificate, ...(!certificate && { jitEnabled: false }) } });
    } else if (action === "role" && typeof input.group === "string" && (input.role === "admin" || input.role === "member")) {
      await tx.customerOrganization.update({ where: { id, name: organization.name }, data: { name: organization.name } });
      if (!await tx.organizationGroup.findFirst({ where: { id: input.group, ...where } })) fail("invalid_input");
      const group = await tx.organizationGroup.update({ where: { id: input.group, ...where }, data: { role: input.role } });
      await reconcile(tx, id, group.members);
    } else fail("invalid_input");
    await ops.audit("directory." + action, "member:" + actor.id, "organization:" + id);
    return { token };
  });
}
