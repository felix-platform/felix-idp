import type { AdminTransaction } from "../infrastructure/db/admin.ts";
import type { Input, Mutation, Session } from "./admin.ts";
import { fail } from "./admin-error.ts";
import { parseMembership } from "../domain/organization-membership.ts";
import { organizationIdPattern, parseClientAccess } from "../domain/client-access.ts";

export async function changeClientAccess(tx: AdminTransaction, actor: string, id: string, input: Input) {
  const access = parseClientAccess(input);
  if (!access || Object.keys(input).length !== 2) fail("invalid_client");
  if (!await tx.clientConfiguration(id)) fail("not_found");
  if (!await tx.replaceClientAccess(id, access)) fail("invalid_client");
  await tx.audit("client.access_updated", actor, `${id} / ${access.accessMode}`);
}

export function organizationAccess({ mutate, memberSubject }: { mutate: Mutation; memberSubject(id: string): string }) {
  return {
    setOrganizationMembership: (session: Session, organizationId: string, input: Input) => {
      const change = parseMembership(input);
      if (!organizationIdPattern.test(organizationId) || !change) fail("invalid_organization_membership");
      return mutate(session, async (tx, actor) => {
        if (actor.role !== "admin") fail("environment_access_denied");
        if (!await tx.readCustomerOrganization(organizationId)) fail("not_found");
        const actorId = memberSubject(actor.id);
        if (change.kind === "add") {
          if (!await tx.addOrganizationMembers(change.subjects, organizationId, actorId)) fail("not_found");
          return;
        }
        const { subject } = change;
        if (change.kind === "status") {
          if (!await tx.setMembershipActive(subject, organizationId, change.active)) fail("membership_changed");
          if (!change.active) await tx.revokeAccess(subject);
          await tx.audit(change.active ? "customer_organization.member_activated" : "customer_organization.member_deactivated",
            actorId, organizationId + " / " + subject);
          return;
        }
        if (change.kind === "role") {
          if (!await tx.changeRole(subject, organizationId, change.role)) fail("not_found");
          await tx.revokeOrganizationAccess(subject, organizationId);
          await tx.audit("customer_organization.role_updated", actorId, `${organizationId} / ${subject} / ${change.role}`);
          return;
        }
        const removed = await tx.removeOrganizationMember(subject, organizationId);
        if (removed === null) fail("not_found");
        if (removed) {
          await tx.revokeOrganizationAccess(subject, organizationId);
          await tx.audit("customer_organization.member_removed", actorId, `${organizationId} / ${subject}`);
        }
      });
    },
  };
}
