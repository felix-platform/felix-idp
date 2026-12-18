import type { AdminTransaction } from "../infrastructure/db/admin.ts";
import type { Input, Mutation, Session } from "./admin.ts";
import { fail } from "./admin-error.ts";

function optionalText(value: unknown, max: number) {
  if (value == null) return null;
  if (typeof value !== "string" || value.trim().length > max || /[\u0000-\u001f]/.test(value)) fail("invalid_profile");
  return value.trim() || null;
}

function metadataValues(value: unknown) {
  if (!value || Array.isArray(value) || typeof value !== "object") fail("invalid_metadata");
  const entries = Object.entries(value);
  if (entries.length > 20 || entries.some(([key, item]) =>
    !key.trim() || key !== key.trim() || key.length > 64 || ["__proto__", "constructor", "prototype"].includes(key)
    || typeof item !== "string" || item.length > 500 || /[\u0000-\u001f]/.test(key + item))) fail("invalid_metadata");
  return Object.fromEntries(entries) as Record<string, string>;
}

// Called under the admin mutation lock so local and federated IDs share a namespace.
export async function profileValues(tx: AdminTransaction, body: Input, subject?: string) {
  const firstName = optionalText(body.firstName, 100);
  const lastName = optionalText(body.lastName, 100);
  const externalId = optionalText(body.externalId, 64);
  if (externalId) {
    const where = { externalId };
    const local = await tx.directory.passwordAccount.findFirst({ where, select: { id: true } });
    const external = await tx.directory.externalAccount.findFirst({ where, select: { id: true } });
    if ((local && "password:" + local.id !== subject) || (external && external.id !== subject)) fail("user_external_id_exists");
  }
  return { firstName, lastName, externalId };
}

export function dashboardDetails(mutate: Mutation, memberSubject: (id: string) => string) {
  return {
    updateAccount: (session: Session, subject: string, body: Input) => mutate(session, async (tx, actor) => {
      const metadata = Object.hasOwn(body, "metadata");
      if (!metadata && !["firstName", "lastName", "externalId"].every(key => Object.hasOwn(body, key))) fail("invalid_profile");
      const data = metadata ? { metadata: metadataValues(body.metadata) } : await profileValues(tx, body, subject);
      const { count } = subject.startsWith("password:")
        ? await tx.directory.passwordAccount.updateMany({ where: { id: subject.slice(9), isAdmin: false }, data })
        : await tx.directory.externalAccount.updateMany({ where: { id: subject }, data });
      if (!count) fail("not_found");
      await tx.audit(metadata ? "account.metadata_updated" : "account.profile_updated", memberSubject(actor.id), subject);
    }, "user_external_id_exists"),

    updateOrganizationMetadata: (session: Session, id: string, body: Input) => mutate(session, async (tx, actor) => {
      const data = { metadata: metadataValues(body.metadata) };
      const { count } = await tx.directory.customerOrganization.updateMany({ where: { id }, data });
      if (!count) fail("not_found");
      await tx.audit("customer_organization.metadata_updated", memberSubject(actor.id), id);
    }),

    deleteDraft: (session: Session, id: string, name: unknown) => mutate(session, async (tx, actor) => {
      if (typeof name !== "string" || !name) fail("invalid_client");
      const { count } = await tx.directory.oidcClient.deleteMany({
        where: { id, name, draft: true, redirectUris: { isEmpty: true }, environmentReadAccess: false },
      });
      if (!count) fail("client_in_use");
      await tx.audit("client.draft_deleted", memberSubject(actor.id), id);
    }),
  };
}
