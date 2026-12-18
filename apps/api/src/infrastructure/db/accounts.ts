import type { Transaction } from "./environment.ts";
import { Prisma } from "@prisma/client";

const bootstrapEvent = { actor: "Bootstrap", action: "team.member_created" };
const memberPrefix = "member:";

export async function isBootstrapMember(db: Transaction, id: string) {
  return Boolean(await db.auditEvent.findFirst({
    where: { ...bootstrapEvent, target: memberPrefix + id }, select: { id: true },
  }));
}

export async function bootstrapPasswordState(db: Transaction) {
  const events = await db.auditEvent.findMany({
    where: { ...bootstrapEvent, target: { startsWith: memberPrefix } }, select: { target: true },
  });
  const members = events.length ? await db.dashboardMember.findMany({
    where: { id: { in: events.flatMap(({ target }) => target ? [target.slice(memberPrefix.length)] : []) }, disabledAt: null },
    select: { passwordHash: true },
  }) : [];
  return { active: members.length > 0, needsPassword: members.some(member => !member.passwordHash) };
}

export async function isActiveAccount(db: Transaction, subject: string, authVersion?: number) {
  if (subject.startsWith("password:")) {
    return Boolean(await db.passwordAccount.findFirst({
      where: { id: subject.slice("password:".length), disabledAt: null, authVersion, isAdmin: false },
      select: { id: true },
    }));
  }
  const account = await db.externalAccount.findFirst({
    where: { id: subject, disabledAt: null },
    select: { id: true },
  });
  return Boolean(account);
}

export async function revokeAccountAccess(db: Transaction, subject: string) {
  await db.oidcRecord.deleteMany({
    where: {
      OR: [
        { payload: { path: ["accountId"], equals: subject } },
        { payload: { path: ["session", "accountId"], equals: subject } },
        { payload: { path: ["result", "login", "accountId"], equals: subject } },
        { payload: { path: ["lastSubmission", "login", "accountId"], equals: subject } },
      ],
    },
  });
}

export async function revokeMemberAccess(db: Transaction, memberId: string) {
  await db.dashboardSession.deleteMany({ where: { memberId } });
  await db.dashboardEmailCode.deleteMany({ where: { accountId: memberId } });
}

const accountSortColumns = {
  name: Prisma.sql`lower(COALESCE(accounts."name", accounts."email"))`,
  "sign-ins": Prisma.sql`activity."signInCount"`,
  "last-sign-in": Prisma.sql`activity."lastSignInAt"`,
  created: Prisma.sql`accounts."createdAt"`,
};

export type DirectoryFilter = {
  subject?: string;
  provider?: string;
  sort?: keyof typeof accountSortColumns;
  ascending?: boolean;
  organization?: string;
  excludeOrganization?: string;
  role?: string;
  membershipStatus?: string;
  dashboard?: boolean;
};

type AccountRow = {
  id: string;
  email: string | null;
  name: string | null;
  provider: string;
  disabledAt: Date | null;
  directoryManaged: boolean;
  avatar?: Uint8Array | null;
  createdAt?: Date;
  signInCount?: number;
  lastSignInAt?: Date | null;
  organizations?: { id: string; name: string; role: string; roleName: string | null; active: boolean;
    canUseKey?: boolean; permissions: string[]; joinedAt?: string | null; groups?: string[] }[];
};

export async function listAccounts(db: Transaction, offset: number, search = "", status = "", directory?: DirectoryFilter) {
  const order = directory?.sort
    ? Prisma.sql`${accountSortColumns[directory.sort]} ${directory.ascending ? Prisma.sql`ASC` : Prisma.sql`DESC`} NULLS LAST,`
    : Prisma.empty;
  const organization = directory?.organization;
  const role = directory?.role ? Prisma.sql`, 'role', ${directory.role}::text` : Prisma.empty;
  const state = directory?.membershipStatus
    ? Prisma.sql`, 'active', ${directory.membershipStatus === "active"}::boolean` : Prisma.empty;
  const organizationFilter = organization === "none"
    ? Prisma.sql`AND affiliations.organizations = '[]'::jsonb`
    : organization
      ? Prisma.sql`AND affiliations.organizations @> jsonb_build_array(jsonb_build_object('id', ${organization}::text${role}${state}))`
      : Prisma.empty;
  const excluded = directory?.excludeOrganization;
  const entitled = Prisma.sql`membership."inactiveAt" IS NULL AND (NOT org."requireSso" OR
    (accounts."provider" = 'saml' AND org."signingCertificate" IS NOT NULL AND EXISTS (
      SELECT 1 FROM "aiquis_idp"."OrganizationIdentity" identity
      WHERE identity."environmentId" = org."environmentId" AND identity."organizationId" = org.id
      AND identity.subject = accounts.id AND identity.active)))`;
  return db.$queryRaw<AccountRow[]>`
    SELECT accounts."id", accounts."email", accounts."name", accounts."provider",
      accounts."disabledAt", accounts."directoryManaged"
      ${directory?.subject && directory.dashboard ? Prisma.sql`, accounts."firstName", accounts."lastName",
        accounts."externalId", accounts."metadata", accounts."hasTotp", accounts."hasPasskey", accounts."hasPassword"` : Prisma.empty}
      ${directory?.dashboard ? Prisma.sql`, accounts."avatar"` : Prisma.empty}
      ${directory ? Prisma.sql`, accounts."createdAt", activity.*, affiliations.organizations` : Prisma.empty}
    FROM (
      SELECT 'password:' || account."id" AS "id", account."email",
        NULLIF(concat_ws(' ', account."firstName", account."lastName"), '') AS "name",
        'password'::text AS "provider", account."disabledAt", account."createdAt", account."id" AS "localId",
        directory."accountId" IS NOT NULL AS "directoryManaged", NULL::bytea AS "avatar",
        account."firstName", account."lastName", account."externalId", account."metadata",
        account."totp" IS NOT NULL AS "hasTotp", account."credentialId" IS NOT NULL AS "hasPasskey", account."passwordHash" IS NOT NULL AS "hasPassword"
      FROM "aiquis_idp"."PasswordAccount" account
      LEFT JOIN "aiquis_idp"."DirectoryUser" directory ON directory."accountId" = account."id" AND directory."environmentId" = account."environmentId"
      WHERE NOT account."isAdmin" AND account."environmentId" = ${db.$environmentId}
      UNION ALL
      SELECT "id", "email", COALESCE(NULLIF(concat_ws(' ', "firstName", "lastName"), ''), "name"),
        "provider", "disabledAt", "createdAt", NULL::text AS "localId", false, "avatar",
        "firstName", "lastName", "externalId", "metadata", "totp" IS NOT NULL, "credentialId" IS NOT NULL, false
      FROM "aiquis_idp"."ExternalAccount" WHERE "environmentId" = ${db.$environmentId}
    ) AS accounts
    ${directory ? Prisma.sql`
      CROSS JOIN LATERAL (
        SELECT COUNT(*)::double precision AS "signInCount", MAX(events."createdAt") AS "lastSignInAt"
        FROM "aiquis_idp"."AuditEvent" events
        WHERE events."environmentId" = ${db.$environmentId} AND events."actor" = accounts."id" AND events."action" = 'app.sign_in'
      ) activity
      CROSS JOIN LATERAL (
        SELECT COALESCE(jsonb_agg(
          jsonb_build_object('id', org."id", 'name', org."name",
            'active', membership."inactiveAt" IS NULL,
            'role', COALESCE(custom."slug", membership."role"::text),
            ${directory.dashboard ? Prisma.sql`'canUseKey', ${entitled},` : Prisma.empty}
            ${directory.dashboard && directory.subject ? Prisma.sql`'joinedAt', membership."joinedAt",
            'groups', ARRAY(
              SELECT g."displayName" FROM "aiquis_idp"."OrganizationIdentity" i
              JOIN "aiquis_idp"."OrganizationGroup" g ON g."environmentId" = i."environmentId"
                AND g."organizationId" = i."organizationId" AND i.id = ANY(g.members)
              WHERE i."environmentId" = org."environmentId" AND i."organizationId" = org.id
                AND i.subject = accounts.id ORDER BY g."displayName"
            ),` : Prisma.empty}
            'roleName', custom."name",
            'permissions', COALESCE(custom."permissions", ARRAY[]::text[])) ORDER BY lower(org."name"), org."id"
        ), '[]'::jsonb) AS organizations
        FROM "aiquis_idp"."CustomerOrganization" org
        JOIN (
          SELECT "organizationId", "role", "customRoleSlug", "inactiveAt", "joinedAt" FROM "aiquis_idp"."CustomerOrganizationMember"
          WHERE "environmentId" = ${db.$environmentId} AND "accountId" = accounts."localId"
          UNION ALL
          SELECT "organizationId", "role", "customRoleSlug", "inactiveAt", "joinedAt" FROM "aiquis_idp"."CustomerOrganizationExternalMember"
          WHERE "environmentId" = ${db.$environmentId} AND accounts."localId" IS NULL AND "accountId" = accounts."id"
        ) membership ON membership."organizationId" = org."id" AND org."environmentId" = ${db.$environmentId}
        LEFT JOIN "aiquis_idp"."CustomRole" custom ON custom."environmentId" = org."environmentId"
          AND custom."organizationId" = org.id AND custom.slug = membership."customRoleSlug"
        ${directory.dashboard ? Prisma.empty : Prisma.sql`WHERE ${entitled}`}
      ) affiliations
    ` : Prisma.empty}
    WHERE (strpos(lower(COALESCE(accounts."email", '')), lower(${search})) > 0
       OR strpos(lower(COALESCE(accounts."name", '')), lower(${search})) > 0
       OR accounts."id" = ${search} OR accounts."externalId" = ${search})
      AND (${status} = '' OR (accounts."disabledAt" IS NULL) = (${status} = 'active'))
      ${directory?.subject ? Prisma.sql`AND accounts."id" = ${directory.subject}` : Prisma.empty}
      ${directory?.provider ? Prisma.sql`AND accounts."provider" = ${directory.provider}` : Prisma.empty}
      ${organizationFilter}
      ${excluded ? Prisma.sql`AND NOT (affiliations.organizations @> jsonb_build_array(jsonb_build_object('id', ${excluded}::text)))` : Prisma.empty}
    ORDER BY ${order} accounts."email" NULLS LAST, accounts."id"
    LIMIT ${directory?.dashboard ? 21 : 51} OFFSET ${offset}
  `;
}

// Validate the whole selection before writing. All queries are scoped to tx's environment.
export async function addOrganizationMembers(tx: Transaction, subjects: readonly string[], organizationId: string) {
  const prefix = "password:";
  const local = subjects.filter(id => id.startsWith(prefix)).map(id => id.slice(prefix.length));
  const external = subjects.filter(id => !id.startsWith(prefix));
  if (local.length && await tx.passwordAccount.count({
    where: { id: { in: local }, isAdmin: false, disabledAt: null },
  }) !== local.length) return null;
  if (external.length && await tx.externalAccount.count({
    where: { id: { in: external }, disabledAt: null },
  }) !== external.length) return null;

  // A concurrent addition or a retried save must not change an existing role or repeat its events.
  const rows = (ids: string[]) => ({
    data: ids.map(accountId => ({ accountId, organizationId })), skipDuplicates: true, select: { accountId: true },
  });
  const added = new Set<string>();
  if (local.length) {
    for (const row of await tx.customerOrganizationMember.createManyAndReturn(rows(local))) added.add(prefix + row.accountId);
  }
  if (external.length) {
    for (const row of await tx.customerOrganizationExternalMember.createManyAndReturn(rows(external))) added.add(row.accountId);
  }
  return subjects.filter(id => added.has(id));
}

export async function removeOrganizationMember(tx: Transaction, subject: string, organizationId: string) {
  const local = subject.startsWith("password:");
  const accountId = local ? subject.slice("password:".length) : subject;
  const account = local
    ? await tx.passwordAccount.findUnique({ where: { id: accountId, isAdmin: false }, select: { id: true } })
    : await tx.externalAccount.findUnique({ where: { id: accountId }, select: { id: true } });
  if (!account) return null;
  const where = { organizationId, accountId };
  return (local ? await tx.customerOrganizationMember.deleteMany({ where })
    : await tx.customerOrganizationExternalMember.deleteMany({ where })).count;
}

export function lockAdminAccounts(client: Transaction) {
  return client.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('aiquis_idp_admin_accounts'))`;
}
