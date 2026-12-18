import { Prisma, type AuditEvent } from "@prisma/client";
import type { Database } from "./environment.ts";

type ResourceEvent = Pick<AuditEvent, "id" | "createdAt" | "action" | "actor" | "target">;

export type AuditFilters = {
  subject?: string;
  organization?: string;
  action?: string;
  actor?: string;
  actorId?: string;
  target?: string;
  q?: string;
  from?: Date;
  to?: Date;
};

function organizationEvents(id: string) {
  return Prisma.sql`(
    (starts_with(e.action, 'customer_organization.') AND (e.target = ${id} OR starts_with(e.target, ${id + " / "})))
    OR (starts_with(e.action, 'directory.') AND e.target IN (${id}, ${"organization:" + id}))
    OR (e.action = 'app.access_policy' AND e.target = ${id})
    OR (starts_with(e.action, 'invitation.') AND EXISTS (
      SELECT 1 FROM "aiquis_idp"."UserInvitation" i
      WHERE i."environmentId" = e."environmentId" AND i."organizationId" = ${id} AND i.id = e.target
    ))
  )`;
}

function userEvents(subject: string) {
  return Prisma.sql`(
    e.actor = ${subject} OR e.target = ${subject}
    OR (starts_with(e.action, 'customer_organization.') AND right(e.target, length(${" / " + subject}::text)) = ${" / " + subject})
    OR (e.action = 'customer_organization.role_updated' AND strpos(e.target, ${" / " + subject + " / "}) > 0)
  )`;
}

function actorName(value: string) {
  return Prisma.sql`AND (
    EXISTS (
      SELECT 1 FROM "aiquis_idp"."DashboardMember" m
      WHERE (e.actor = 'member:' || m.id OR (e.action = 'admin.sign_in' AND e.actor = 'password:' || m.id))
        AND strpos(lower(concat_ws(' ', m."displayName", m.email)), lower(${value})) > 0
    )
    OR EXISTS (
      SELECT 1 FROM "aiquis_idp"."PasswordAccount" p
      WHERE p."environmentId" = e."environmentId" AND e.actor = 'password:' || p.id
        AND strpos(lower(concat_ws(' ', p."firstName", p."lastName", p.email)), lower(${value})) > 0
    )
    OR EXISTS (
      SELECT 1 FROM "aiquis_idp"."ExternalAccount" a
      WHERE a."environmentId" = e."environmentId" AND a.id = e.actor
        AND strpos(lower(concat_ws(' ', a.name, a."firstName", a."lastName", a.email)), lower(${value})) > 0
    )
  )`;
}

export function resourceAuditEvents(db: Database, cursor: string | undefined, limit: number,
  { organization, subject, action, from, to, actor, actorId, target, q }: AuditFilters) {
  // Keep every constraint in the environment-scoped query, before cursor pagination.
  if (!organization && !subject) throw new Error("A resource is required");
  return db.$queryRaw<ResourceEvent[]>`
    SELECT e.id, e."createdAt", e.action, e.actor, e.target
    FROM "aiquis_idp"."AuditEvent" e
    WHERE e."environmentId" = ${db.$environmentId}
      AND ${organization ? organizationEvents(organization) : userEvents(subject!)}
      ${actor ? actorName(actor) : Prisma.empty}
      ${actorId ? Prisma.sql`AND strpos(lower(e.actor), lower(${actorId})) > 0` : Prisma.empty}
      ${target ? Prisma.sql`AND strpos(lower(e.target), lower(${target})) > 0` : Prisma.empty}
      ${q ? Prisma.sql`AND strpos(lower(concat_ws(' ', e.id, e.action, e.actor, e.target)), lower(${q})) > 0` : Prisma.empty}
      ${action ? Prisma.sql`AND e.action = ${action}` : Prisma.empty}
      ${from ? Prisma.sql`AND e."createdAt" >= ${from}` : Prisma.empty}
      ${to ? Prisma.sql`AND e."createdAt" < ${to}` : Prisma.empty}
      ${cursor ? Prisma.sql`AND (e."createdAt", e.id) < (
        SELECT c."createdAt", c.id FROM "aiquis_idp"."AuditEvent" c
        WHERE c."environmentId" = ${db.$environmentId} AND c.id = ${cursor}
      )` : Prisma.empty}
    ORDER BY e."createdAt" DESC, e.id DESC LIMIT ${limit}
  `;
}
