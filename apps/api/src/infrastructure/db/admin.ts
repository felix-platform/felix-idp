import type { Database, Transaction } from "./environment.ts";
import type { ConsoleEnvironmentKind, Prisma } from "@prisma/client";
import type { DirectoryFilter } from "./accounts.ts";
import { accessOperations } from "./client-access.ts";
import { dashboardExternalMethods } from "../../domain/login-methods.ts";
import { addOrganizationMembers, bootstrapPasswordState, listAccounts, lockAdminAccounts, removeOrganizationMember, revokeAccountAccess } from "./accounts.ts";
import { resourceAuditEvents, type AuditFilters } from "./resource-audit.ts";
import { accountSessions } from "./session-history.ts";
import { applicationOrder, invitationRepository } from "./invitations.ts";
import { userMail, recordDelivery } from "./user-mail.ts";
import { createSettingsRepository } from "./settings.ts";

export type WorkspaceParent = "organization" | "project";
export type WorkspaceNames = { organizationName: string; projectName: string };
export type EnvironmentInput = {
  issuer: string; projectId: string; name: string; kind?: ConsoleEnvironmentKind | null;
  initialKind?: ConsoleEnvironmentKind | null; createOnly: boolean;
};
export type AdminRepository = ReturnType<typeof createAdminRepository>;
export type AdminTransaction = ReturnType<typeof transactionOperations>;
export type SessionRow = NonNullable<Awaited<ReturnType<typeof readSession>>>;

const publicMemberFields = { role: true, id: true, email: true, displayName: true, disabledAt: true };
const clientFields = { id: true, name: true, redirectUris: true };
const customerOrganizationFields = { id: true, name: true, domains: true, externalId: true, createdAt: true, networks: true, requireMfa: true };
const apiKeyFields = { id: true, name: true, suffix: true, createdAt: true };

export function readSession(client: Transaction, tokenHash: string, includeAvatar = false) {
  return client.dashboardSession.findFirst({
    where: { tokenHash, expiresAt: { gt: new Date() }, member: { disabledAt: null } },
    select: { pending: true, authVersion: true, member: { select: {
      role: true, id: true, email: true, displayName: true, authVersion: true, avatar: includeAvatar,
    } } },
  });
}

function transactionOperations(tx: Transaction) {
  return {
    directory: tx,
    ...accessOperations(tx),
    saveAccessPolicy: async (id: string, data: { requireMfa: boolean; networks: string[] }) => {
      if (id === "all") return tx.ipAllowlist.upsert({ where: { environmentId_scope: { environmentId: tx.$environmentId, scope: "app" } },
        create: { scope: "app", networks: [], requireMfa: data.requireMfa }, update: { requireMfa: data.requireMfa } });
      return (await tx.customerOrganization.updateMany({ where: { id }, data })).count;
    },
    saveNetworks: (scope: string, networks: string[]) => tx.ipAllowlist.upsert({
      where: { environmentId_scope: { environmentId: tx.$environmentId, scope } }, create: { scope, networks }, update: { networks },
    }),
    settings: createSettingsRepository(tx),
    invitations: invitationRepository(tx),
    lockAccounts: () => lockAdminAccounts(tx),
    readSession: (tokenHash: string) => readSession(tx, tokenHash),
    deleteSession: (tokenHash: string) => tx.dashboardSession.deleteMany({ where: { tokenHash } }),
    addSession: (data: Prisma.DashboardSessionUncheckedCreateInput) => tx.dashboardSession.create({ data }),
    async audit(action: string, actor: string, target?: string | null) {
      return tx.auditEvent.create({ data: { action, actor, target } });
    },
    updateCustomerOrganization: (id: string, data: { name: string; domains: string[]; externalId: string | null }) =>
      tx.customerOrganization.updateMany({ where: { id }, data }),
    deleteEmptyOrganization: (id: string, name: string) => tx.customerOrganization.deleteMany({
      where: { id, name, members: { none: {} }, externalMembers: { none: {} }, identities: { none: {} }, groups: { none: {} },
        clientAccess: { none: {} }, invites: { none: {} }, directoryHash: null, signingCertificate: null, entraTenant: null, originConnection: null },
    }),
    createCustomerOrganization: (data: Prisma.CustomerOrganizationUncheckedCreateInput) => tx.customerOrganization.create({ data, select: customerOrganizationFields }),
    readCustomerOrganization: (id: string) => tx.customerOrganization.findUnique({ where: { id }, select: { id: true } }),
    async addOrganizationMembers(subjects: readonly string[], organizationId: string, actor: string) {
      const added = await addOrganizationMembers(tx, subjects, organizationId);
      if (!added) return false;
      if (added.length) {
        await tx.auditEvent.createMany({ data: added.map(subject => ({
          action: "customer_organization.member_added", actor, target: `${organizationId} / ${subject}`,
        })) });
      }
      return true;
    },
    async removeOrganizationMember(subject: string, organizationId: string) {
      return removeOrganizationMember(tx, subject, organizationId);
    },
    revokeApiKey: async (id: string) => (await tx.environmentApiKey.deleteMany({ where: { id } })).count === 1,
    findActiveMember: (identity: Prisma.DashboardMemberWhereUniqueInput) => tx.dashboardMember.findUnique({
      where: { ...identity, disabledAt: null }, select: { id: true, authVersion: true, role: true, totp: true, credentialId: true },
    }),

    createMember: (email: string, displayName: string | null, role: string) => tx.dashboardMember.create({ data: { email, displayName, role }, select: { id: true } }),
    updateMemberProfile: (id: string, displayName: string | null) => tx.dashboardMember.update({ where: { id }, data: { displayName }, select: { id: true } }),
    saveMemberAvatar: (id: string, avatar: Uint8Array<ArrayBuffer>) => tx.dashboardMember.update({ where: { id }, data: { avatar }, select: { id: true } }),
    hasEnvironment: async (issuer: string) => Boolean(await tx.consoleEnvironment.findUnique({
      where: { issuer }, select: { issuer: true },
    })),
    hasEnvironmentName: async (projectId: string, name: string) => Boolean(await tx.consoleEnvironment.findUnique({
      where: { projectId_name: { projectId, name } }, select: { issuer: true },
    })),
    workspaceParent(type: WorkspaceParent, id: string | null, { organizationName, projectName }: WorkspaceNames) {
      if (type === "organization") return tx.consoleOrganization.findUnique({
        where: id ? { id } : { name: organizationName }, select: { id: true, name: true },
      });
      return tx.consoleProject.findFirst({
        where: id ? { id } : { name: projectName, organization: { name: organizationName } },
        select: { id: true, name: true, organization: { select: { name: true } } },
      });
    },
    renameWorkspaceParent(type: WorkspaceParent, id: string, name: string) {
      const args = { where: { id }, data: { name }, select: { id: true } };
      return type === "organization" ? tx.consoleOrganization.update(args) : tx.consoleProject.update(args);
    },
    ensureOrganization: (name: string) => tx.consoleOrganization.upsert({
      where: { name }, update: {}, create: { name },
    }),
    createProject: (organizationId: string, name: string) => tx.consoleProject.create({
      data: { organizationId, name }, select: { id: true, name: true },
    }),
    ensureProject: (organizationId: string, name: string) => tx.consoleProject.upsert({
      where: { organizationId_name: { organizationId, name } }, update: {}, create: { organizationId, name },
    }),
    async environmentProject(issuer: string) {
      const row = await tx.consoleEnvironment.findUnique({
        where: { issuer }, select: { project: { select: { name: true, organization: { select: { name: true } } } } },
      });
      return row?.project;
    },
    async renameEnvironment(issuer: string, name: string) {
      return (await tx.consoleEnvironment.updateMany({ where: { issuer }, data: { name } })).count;
    },
    saveEnvironment({ issuer, projectId, name, kind, initialKind, createOnly }: EnvironmentInput) {
      const create = { issuer, projectId, name, kind: initialKind };
      if (createOnly) return tx.consoleEnvironment.create({ data: create });
      return tx.consoleEnvironment.upsert({ where: { issuer }, update: { projectId, name, kind }, create });
    },

    clientConfiguration: (id: string) => tx.oidcClient.findUnique({ where: { id }, select: {
      redirectUris: true, maxSessionSeconds: true, idleTimeoutSeconds: true, accessTokenSeconds: true,
    } }),
    updateClient: (id: string, data: Prisma.OidcClientUpdateInput) => tx.oidcClient.update({ where: { id }, data }),
    discardEnvironmentTokens: (id: string) => tx.oidcRecord.deleteMany({
      where: { kind: "ClientCredentials", payload: { path: ["clientId"], equals: id } },
    }),
    discardPendingAuthorizations: (id: string) => tx.oidcRecord.deleteMany({
      where: { OR: [
        { kind: "AuthorizationCode", payload: { path: ["clientId"], equals: id } },
        { kind: "Interaction", payload: { path: ["params", "client_id"], equals: id } },
      ] },
    }),

    async createAccount(email: string, profile: Pick<Prisma.PasswordAccountCreateInput, "firstName" | "lastName" | "externalId">) {
      return tx.passwordAccount.create({ data: { email, ...profile }, select: { id: true } });
    },
    isDirectoryManaged: async (accountId: string) => Boolean(await tx.directoryUser.findUnique({
      where: { accountId }, select: { accountId: true },
    })),
    async setAccountDisabled(subject: string, disabledAt: Date | null) {
      const local = subject.startsWith("password:");
      const where = { id: local ? subject.slice("password:".length) : subject, disabledAt: disabledAt ? null : { not: null } };
      const result = local
        ? await tx.passwordAccount.updateMany({ where: { ...where, isAdmin: false }, data: { disabledAt, authVersion: { increment: 1 } } })
        : await tx.externalAccount.updateMany({ where, data: { disabledAt } });
      if (result.count && disabledAt) {
        await tx.scopedApiKey.updateMany({
          where: { revokedAt: null, ...(local ? { localAccountId: where.id } : { externalAccountId: where.id }) },
          data: { revokedAt: disabledAt },
        });
      }
      return result.count > 0;
    },
    async invalidateActiveAccount(subject: string) {
      if (!subject.startsWith("password:")) {
        return Boolean(await tx.externalAccount.count({ where: { id: subject, disabledAt: null } }));
      }
      const result = await tx.passwordAccount.updateMany({
        where: { id: subject.slice("password:".length), disabledAt: null, isAdmin: false }, data: { authVersion: { increment: 1 } },
      });
      return result.count > 0;
    },
    revokeAccess: (subject: string) => revokeAccountAccess(tx, subject),
    clearEmailCodes: (accountId: string) => tx.emailLoginCode.deleteMany({ where: { accountId } }),
  };
}

export function createAdminRepository(db: Database) {
  return {
    enterpriseStatus: async () => ({
      saml: await db.customerOrganization.count({ where: { signingCertificate: { not: null } } }),
      scim: await db.customerOrganization.count({ where: { directoryHash: { not: null } } }),
    }),
    accessPolicy: async (id: string) => id === "all"
      ? { networks: [], requireMfa: (await db.ipAllowlist.findUnique({ where: { environmentId_scope: { environmentId: db.$environmentId, scope: "app" } } }))?.requireMfa ?? false }
      : db.customerOrganization.findUnique({ where: { id }, select: { networks: true, requireMfa: true } }),
    async networks(scope: string) {
      return (await db.ipAllowlist.findUnique({ where: { environmentId_scope: { environmentId: db.$environmentId, scope } } }))?.networks ?? [];
    },
    userMail: (subject: string, page: number) => userMail(db, subject, page),
    invitationDelivery: (recipient: string, sent: boolean) => recordDelivery(db, { recipient, kind: "invitation", sent }),
    invitations: invitationRepository(db),
    async transaction<T>(work: (tx: AdminTransaction) => Promise<T>, conflictError?: Error) {
      try {
        return await db.$transaction(tx => work(transactionOperations(tx)));
      } catch (error) {
        if (conflictError && error instanceof Error && "code" in error && error.code === "P2002") throw conflictError;
        throw error;
      }
    },
    readSession: (tokenHash: string, includeAvatar?: boolean) => readSession(db, tokenHash, includeAvatar),
    bootstrapPasswordState: () => bootstrapPasswordState(db),
    listApiKeys: () => db.environmentApiKey.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: apiKeyFields,
    }),
    hasApiKey: async (tokenHash: string) => Boolean(await db.environmentApiKey.findUnique({
      where: { tokenHash }, select: { id: true },
    })),
    readActiveMember: (email: string) => db.dashboardMember.findFirst({
      where: { email, disabledAt: null, role: "admin" }, select: { id: true, email: true, authVersion: true },
    }),
    getMicrosoftDashboardMethod: () => db.loginMethod.findUnique({
      where: { environmentId_id: { environmentId: db.$environmentId, id: dashboardExternalMethods.microsoft } }, select: { enabled: true, tenantId: true },
    }),
    hasMicrosoftAdmin: async (tenantId: string) => Boolean(await db.dashboardMember.findFirst({
      where: { disabledAt: null, microsoftIdentity: { startsWith: `${tenantId}:` } }, select: { id: true },
    })),

    async overview(since: Date) {
      const createdAt = { gte: since };
      const [local, external, clients, signInsLast7Days, auditEventsLast7Days] = await db.$transaction([
        db.passwordAccount.count({ where: { isAdmin: false } }), db.externalAccount.count(), db.oidcClient.count(),
        db.auditEvent.count({ where: { createdAt, action: "app.sign_in" } }), db.auditEvent.count({ where: { createdAt } }),
      ]);
      return { accounts: local + external, clients, signInsLast7Days, auditEventsLast7Days };
    },
    accountSessions: (subject: string, offset: number, limit: number, showDevice: boolean) =>
      accountSessions(db, subject, offset, limit, showDevice),
    listAccounts: (offset: number, search?: string, status?: string, directory?: DirectoryFilter) => listAccounts(db, offset, search, status, directory),
    listCustomerOrganizations: (offset: number, limit: number, search: string, domain?: string, users?: string,
      options: { since?: Date; until?: Date; id?: string; sso?: string; sync?: string; ssoProvider?: string; syncProvider?: string; sort?: string; direction?: string } = {}) => db.customerOrganization.findMany({
      where: {
        id: options.id,
        createdAt: { gte: options.since, lt: options.until },
        signingCertificate: options.sso ? options.sso === "enabled" ? { not: null } : null : undefined,
        directoryHash: options.sync ? options.sync === "enabled" ? { not: null } : null : undefined,
        ...(users === "assigned" && { OR: [{ members: { some: {} } }, { externalMembers: { some: {} } }] }),
        ...(users === "empty" && { members: { none: {} }, externalMembers: { none: {} } }),
        AND: [
          // A disabled SAML connection retains its tenant. SCIM retains the last successful sync.
          ...(options.ssoProvider || options.sso === "inactive" ? [{ entraTenant: { not: null } }] : []),
          ...(options.sso === "unset" ? [{ entraTenant: null }] : []),
          ...(options.syncProvider || options.sync === "inactive" ? [{ OR: [
            { directoryHash: { not: null } }, { directoryUpdatedAt: { not: null } },
          ] }] : []),
          ...(options.sync === "unset" ? [{ directoryUpdatedAt: null }] : []),
          ...(search ? [{ OR: [
            { name: { contains: search.replaceAll(/[\\%_]/g, "\\$&"), mode: "insensitive" as const } },
            { id: search }, { externalId: { equals: search } },
            ...(domain ? [{ domains: { has: domain } }] : []),
          ] }] : []),
        ],
      },
      skip: offset, take: limit, orderBy: [
        options.sort === "name" ? { name: options.direction === "asc" ? "asc" : "desc" }
          : { createdAt: options.direction === "asc" ? "asc" : "desc" }, { id: "desc" }],
      select: { ...customerOrganizationFields, metadata: Boolean(options.id), originConnection: Boolean(options.id), jitEnabled: Boolean(options.id), requireSso: Boolean(options.id),
        customRoles: options.id ? { orderBy: { name: "asc" }, select: { name: true, slug: true, description: true, permissions: true,
          _count: { select: { members: true, externalMembers: true } } } } : false,
        signingCertificate: true, directoryHash: true,
        entraTenant: true, directoryUpdatedAt: true,
        _count: { select: { members: true, externalMembers: true } } },
    }).then(rows => rows.map(({ signingCertificate, directoryHash, entraTenant, directoryUpdatedAt, ...row }) => ({
      ...row, sso: Boolean(signingCertificate), sync: Boolean(directoryHash),
      ssoProvider: entraTenant ? "entra" : null, syncProvider: directoryHash || directoryUpdatedAt ? "entra" : null,
    }))),
    listAuditEvents: (cursor: string | undefined, limit: number, scope: string | undefined,
      filters: AuditFilters) => {
      if (filters.organization || filters.subject) return resourceAuditEvents(db, cursor, limit, filters);
      const { action, from, to } = filters;
      const OR = scope === "team" ? [
        { action: { startsWith: "team." } },
        { action: { startsWith: "workspace." } },
        { action: { in: ["admin.sign_in", "admin.sign_out"] } },
      ] : undefined;
      return db.auditEvent.findMany({
        where: { OR, action: action || undefined, createdAt: { gte: from, lt: to } },
        select: { id: true, createdAt: true, action: true, actor: true, target: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit,
        ...(cursor && { cursor: { id: cursor, environmentId: db.$environmentId }, skip: 1 }),
      });
    },
    lookupActors(localIds: Set<string>, externalIds: Set<string>, memberIds: Set<string>) {
      return Promise.all([
        localIds.size ? db.passwordAccount.findMany({
          where: { id: { in: [...localIds] } }, select: { id: true, email: true },
        }) : [],
        externalIds.size ? db.externalAccount.findMany({
          where: { id: { in: [...externalIds] } }, select: { id: true, email: true, name: true },
        }) : [],
        memberIds.size ? db.dashboardMember.findMany({
          where: { id: { in: [...memberIds] } }, select: { id: true, email: true },
        }) : [],
      ]);
    },
    listOrganizations: () => db.consoleOrganization.findMany({
      orderBy: { name: "asc" },
      select: { id: true, name: true, projects: {
        orderBy: { name: "asc" }, select: { id: true, name: true, environments: {
          orderBy: { name: "asc" }, select: { issuer: true, name: true, kind: true },
        } },
      } },
    }),
    countActiveAdmins: () => db.dashboardMember.count({ where: { disabledAt: null } }),
    async listMembers(offset: number, limit: number, search: string, status?: string, role?: string) {
      // Prisma's contains filter uses LIKE; the dashboard searches for literal characters.
      const contains = search.replace(/[\\%_]/g, "\\$&");
      const textFilter = { contains, mode: "insensitive" } as const;
      const members = await db.dashboardMember.findMany({
        where: {
          role, ...(search && { OR: [{ email: textFilter }, { displayName: textFilter }] }),
          ...(status && { disabledAt: status === "active" ? null : { not: null } }),
        },
        select: { ...publicMemberFields, avatar: true, totp: true, credentialId: true, lockedUntil: true },
        orderBy: [{ email: "asc" }, { id: "asc" }], skip: offset, take: limit,
      });
      if (!members.length) return [];

      const activity = await db.auditEvent.groupBy({
        by: ["actor"], _max: { createdAt: true },
        where: { OR: [
          { actor: { in: members.map(({ id }) => `member:${id}`) } },
          // Before the member split, successful dashboard logins recorded the migrated ID with this prefix.
          { action: "admin.sign_in", actor: { in: members.map(({ id }) => `password:${id}`) } },
        ] },
      });
      const lastActiveById = new Map<string, Date>();
      for (const { actor, _max } of activity) {
        if (!actor || !_max.createdAt) continue;
        const id = actor.slice(actor.indexOf(":") + 1);
        const previous = lastActiveById.get(id);
        if (!previous || previous < _max.createdAt) lastActiveById.set(id, _max.createdAt);
      }
      return members.map(({ totp, credentialId, ...member }) => ({ ...member, mfa: Boolean(totp || credentialId), lastActiveAt: lastActiveById.get(member.id) ?? null }));
    },
    listClients: (includeAccess: boolean) => db.oidcClient.findMany({
      select: includeAccess ? { ...clientFields,
        initiateLoginUrl: true, signOutRedirectUris: true, signUpUrl: true, invitationUrl: true, passwordResetUrl: true,
        maxSessionSeconds: true, idleTimeoutSeconds: true, accessTokenSeconds: true, allowedOrigins: true, createdAt: true, draft: true, environmentReadAccess: true, accessMode: true,
        allowedOrganizations: { select: { organizationId: true } } } : clientFields,
      orderBy: applicationOrder,
    }),
    listMethods: (ids: string[]) => db.loginMethod.findMany({ where: { id: { in: ids } } }),
  };
}
