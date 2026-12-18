import type { Input, Mutation, Session } from "./admin.ts";
import type { AdminTransaction } from "../infrastructure/db/admin.ts";
import { fail } from "./admin-error.ts";
import { organizationIdPattern } from "../domain/client-access.ts";
import { builtInRole, permissionPattern, rolePattern } from "../domain/organization-membership.ts";
import { isStringArray } from "../domain/input.ts";

function checkAdmin(role: string, organizationId: string) {
  if (role !== "admin") fail("environment_access_denied");
  if (!organizationIdPattern.test(organizationId)) fail("invalid_organization");
}

async function existingRole(tx: AdminTransaction, organizationId: string, slug: string) {
  if (!rolePattern.test(slug) || builtInRole(slug)) fail("invalid_role");
  const role = await tx.directory.customRole.findFirst({ where: { organizationId, slug },
    select: { _count: { select: { members: true, externalMembers: true } } } });
  if (!role) fail("not_found");
  return role._count;
}

export function organizationPolicies(mutate: Mutation) {
  return {
    saveOrganizationPolicy(session: Session, id: string, input: Input) {
      return mutate(session, async (ops, actor) => {
        checkAdmin(actor.role, id);
        if (input.requireSso === undefined && input.jitEnabled === undefined) fail("invalid_input");
        const tx = ops.directory;
        const org = await tx.customerOrganization.findUnique({ where: { id } });
        if (!org) fail("not_found");
        // Each editor submits only its setting. Keep the other policy as it is inside the transaction.
        const { requireSso = org.requireSso, jitEnabled = org.jitEnabled } = input;
        if (typeof requireSso !== "boolean" || typeof jitEnabled !== "boolean") fail("invalid_input");
        if ((requireSso || jitEnabled) && (!org.signingCertificate || !org.entraTenant)) fail("sso_unavailable");
        if (jitEnabled && !org.originConnection && !org.domains.length) fail("jit_domain_required");
        await tx.customerOrganization.update({ where: { id }, data: { requireSso, jitEnabled } });
        if (requireSso && !org.requireSso) {
          // Invalidate previously issued grants to restricted clients. Other
          // organizations keep their membership, role and login configuration.
          await ops.revokeOrganizationTokens(id);
        }
        await ops.audit("customer_organization.sign_in_policy", "member:" + actor.id, id);
      });
    },
    saveRole(session: Session, organizationId: string, input: Input, original?: string) {
      const name = typeof input.name === "string" ? input.name.trim() : "";
      const description = typeof input.description === "string" ? input.description.trim() : "";
      const { slug, permissions } = input;
      if (!name || name.length > 80 || description.length > 256 || typeof slug !== "string"
        || !rolePattern.test(slug) || builtInRole(slug) || (original !== undefined && slug !== original)
        || !isStringArray(permissions) || permissions.length > 32 || !permissions.every(p => permissionPattern.test(p))) fail("invalid_role");
      return mutate(session, async (ops, actor) => {
        checkAdmin(actor.role, organizationId);
        if (!await ops.readCustomerOrganization(organizationId)) fail("not_found");
        const roles = ops.directory.customRole;
        const data = { name, description, permissions: [...new Set(permissions)].sort() };
        if (original !== undefined) {
          await existingRole(ops, organizationId, slug);
          await roles.update({ where: { organizationId_slug: { organizationId, slug } }, data });
        } else {
          await roles.create({ data: { organizationId, slug, ...data } });
        }
        await ops.audit(original ? "customer_organization.role_edited" : "customer_organization.role_created",
          "member:" + actor.id, organizationId + " / " + slug);
      }, "role_exists");
    },
    removeRole(session: Session, organizationId: string, slug: string) {
      return mutate(session, async (ops, actor) => {
        checkAdmin(actor.role, organizationId);
        const count = await existingRole(ops, organizationId, slug);
        if (count.members + count.externalMembers > 0) fail("role_in_use");
        // Role changes and invitations share the account lock. A pending grant
        // must not point at a different role recreated with the same slug.
        if (await ops.directory.userInvitation.findFirst({
          where: { organizationId, role: slug, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
          select: { id: true },
        })) fail("invitation_role_in_use");
        await ops.directory.customRole.delete({ where: { organizationId_slug: { organizationId, slug } } });
        await ops.audit("customer_organization.role_deleted", "member:" + actor.id, organizationId + " / " + slug);
      });
    },
  };
}
