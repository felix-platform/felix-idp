import { clientSettings, checkSessionPolicy, type ClientSettings } from "./client-settings.ts";
import { directoryActions } from "./directory.ts";
import { X509Certificate } from "node:crypto";
import { readSamlConfig } from "../infrastructure/auth/saml.ts";
import type { AdminRepository, AdminTransaction, SessionRow, WorkspaceNames, WorkspaceParent } from "../infrastructure/db/admin.ts";
import type { Address } from "../domain/ip-allowlist.ts";
import type { ExternalClaims } from "./external-login.ts";
import type { Credentials } from "./sign-in.ts";
import type { MethodInput } from "./settings.ts";
import { issuerId } from "../domain/issuer.ts";
import { dashboardDetails, profileValues } from "./dashboard-details.ts";
import { scopedKeyActions } from "./scoped-keys.ts";
import { rolePattern } from "../domain/organization-membership.ts";
import { organizationPolicies } from "./organization-policies.ts";
import { organizationAccess, changeClientAccess } from "./organization-access.ts";
import { organizationIdPattern } from "../domain/client-access.ts";
import { permits, validNetworks } from "../domain/ip-allowlist.ts";
import { createHash, randomBytes } from "node:crypto";
import { domainToASCII } from "node:url";
import { externalSubject, microsoftTenantPattern, normalizeEmail } from "../domain/identity.ts";
import { dashboardExternalMethods, dashboardLoginMethods, dashboardPasswordMethod, dashboardSamlMethod, externalProvider, loginMethods, parseClientUrls } from "../domain/login-methods.ts";
import { AdminError, fail } from "./admin-error.ts";
import { createInvitations } from "./invitations.ts";
import { validNewPassword } from "../domain/password.ts";

export type Input = Record<string, unknown>;
export type DashboardSession = { tokenHash: string; member: SessionRow["member"]; pending: boolean };
export type Session = DashboardSession | {
  tokenHash?: never;
  member: Pick<SessionRow["member"], "id" | "authVersion" | "email">;
};
export type Mutation = <T>(session: Session, work: (tx: AdminTransaction, actor: { id: string; role: string }) => Promise<T>,
  conflictCode?: string) => Promise<T>;
type ClientValues = Partial<ClientSettings> & { name: string; redirectUris: string[]; environmentReadAccess?: boolean };
type UserFilters = { sessionPage?: number; showDevice?: boolean; membershipStatus?: string; excludeOrganization?: string; role?: string; subject?: string; provider?: string; organization?: string; sort?: string; direction?: string; dashboard?: boolean };
type AdminOptions = Credentials & {
  sharedSaml?: ReturnType<typeof readSamlConfig>;
  repository: AdminRepository;
  issuer: URL;
  externalIssuer?: URL;
  consoleEnvironment?: WorkspaceNames & { name: string };
};
export type AdminService = ReturnType<typeof createAdminService>;

export const adminSessionSeconds = 8 * 60 * 60;
const pageSize = 50;
const editableMethods = [...loginMethods, ...dashboardLoginMethods];
const memberSubject = (id: string) => `member:${id}`;
const passwordSubject = (id: string) => `password:${id}`;
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

function workspaceName(value: unknown) {
  const name = typeof value === "string" ? value.trim() : "";
  return name && name.length <= 100 ? name : null;
}

function customerDomains(values: unknown) {
  if (!Array.isArray(values) || values.length > 10) fail("invalid_customer_domains");
  const domains = new Set<string>();
  for (const value of values) {
    const candidate = typeof value === "string" ? value.trim() : "";
    const domain = /^[\p{L}\p{M}\p{N}.-]+$/u.test(candidate) ? domainToASCII(candidate).toLowerCase() : "";
    if (domain.length > 253 || !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(domain)) {
      fail("invalid_customer_domain");
    }
    domains.add(domain);
  }
  return [...domains];
}

function memberDisplayName(value: unknown) {
  if (value === null) return null;
  if (typeof value !== "string" || value.trim().length > 100) fail("invalid_display_name");
  return value.trim() || null;
}

function inferEnvironmentKind(name: string) {
  const normalized = name.trim().toLowerCase();
  if (["production", "prod", "prd", "本番"].includes(normalized)) return "production";
  if (["staging", "stage", "stg", "development", "dev", "test", "testing", "qa", "local", "preview", "sandbox", "検証", "開発", "ステージング"].includes(normalized)) return "nonproduction";
  return null;
}

function currentMember(session: SessionRow | null) {
  return session && session.authVersion === session.member.authVersion ? session.member : undefined;
}

function pageOffset(page: number, size = pageSize) {
  const offset = (page - 1) * size;
  if (page < 1 || !Number.isSafeInteger(offset) || !Number.isInteger(page)) fail("invalid_page");
  return offset;
}

function clientValues(body: Input, issuer: URL): ClientValues;
function clientValues(body: Input, issuer: URL, required: false): Partial<ClientValues>;
function clientValues(body: Input, issuer: URL, required = true): Partial<ClientValues> {
  const values: Partial<ClientValues> = {};
  if (required || Object.hasOwn(body ?? {}, "name")) {
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    if (!name || name.length > 100) fail("invalid_client");
    values.name = name;
  }
  if (required && !Object.hasOwn(body, "redirectUris")) values.redirectUris = [];
  else if (Object.hasOwn(body ?? {}, "redirectUris")) {
    const redirectUris = parseClientUrls(body?.redirectUris, issuer);
    if (!redirectUris) fail("invalid_client");
    values.redirectUris = redirectUris;
  }
  if (!required) Object.assign(values, clientSettings(body ?? {}, issuer));
  if (!required && Object.hasOwn(body ?? {}, "environmentReadAccess")) {
    if (typeof body.environmentReadAccess !== "boolean") fail("invalid_client");
    values.environmentReadAccess = body.environmentReadAccess;
  }
  if (!Object.keys(values).length) fail("invalid_client");
  return values;
}

function environmentOrigin(input: unknown, issuer: URL) {
  const value = typeof input === "string" && input.length <= 320 ? input.trim() : "";
  let url;
  try { url = new URL(value); } catch { fail("invalid_environment"); }
  if ((url.protocol !== "https:" && !(url.protocol === "http:" && url.origin === issuer.origin))
      || url.username || url.password || url.pathname !== "/" || url.search || url.hash) fail("invalid_environment");
  return url.origin;
}

function readEnvironment(input: Input, issuer: URL) {
  const organizationName = workspaceName(input?.organizationName);
  const projectName = workspaceName(input?.projectName);
  const name = workspaceName(input?.environmentName);
  const kind = input?.kind;
  const createOnly = input?.createOnly === true;
  const origin = environmentOrigin(input?.issuer, issuer);
  if (!organizationName || !projectName || !name
      || (kind !== undefined && kind !== "production" && kind !== "nonproduction")) fail("invalid_environment");
  if (createOnly && origin === issuer.origin) fail("environment_exists");
  return { organizationName, projectName, name, kind, createOnly, origin } as const;
}


function methodValues(id: string, body: Input): MethodInput {
  if (!editableMethods.includes(id)) fail("not_found");
  if (typeof body?.enabled !== "boolean") fail("invalid_method");
  const enabled = body.enabled;
  const external = externalProvider(id);
  const clientId = external ? body.clientId : undefined;
  const clientSecret = external ? body.clientSecret : undefined;
  const tenantId = external === "microsoft" && typeof body.tenantId === "string" ? body.tenantId.trim().toLowerCase() : undefined;
  if ((external && (typeof clientId !== "string" || clientId.trim().length > 320
      || (clientSecret !== undefined && (typeof clientSecret !== "string" || clientSecret.length > 1000))))
      || (external === "microsoft" && ((enabled || tenantId) && !microsoftTenantPattern.test(tenantId ?? "")))) fail("invalid_method");
  return { enabled, clientId: typeof clientId === "string" ? clientId.trim() || null : null,
    clientSecret: typeof clientSecret === "string" ? clientSecret.trim() : undefined, tenantId: tenantId || null };
}

export function createAdminService({ sharedSaml, repository, issuer, externalIssuer = issuer, emailCodes, settings, checkPassword, resetPassword, consoleEnvironment }: AdminOptions) {
  const currentEnvironment = consoleEnvironment ?? { organizationName: "Felix", projectName: "Felix IdP", name: "Local" };

  async function isImplicitProject(tx: AdminTransaction, organizationName: string, projectName: string) {
    return organizationName === currentEnvironment.organizationName && projectName === currentEnvironment.projectName
      && !await tx.hasEnvironment(issuer.origin);
  }

  // The deployment defaults appear in the directory before they have database rows.
  // Keep their relationships when an operator first renames any part of that hierarchy.
  async function registerImplicitEnvironment(tx: AdminTransaction, newName?: string) {
    if (await tx.hasEnvironment(issuer.origin)) return null;
    const { organizationName, projectName, name } = currentEnvironment;
    const organization = await tx.ensureOrganization(organizationName);
    const project = await tx.ensureProject(organization.id, projectName);
    const environmentName = newName ?? name;
    if (await tx.hasEnvironmentName(project.id, environmentName)) fail("environment_exists");
    await tx.saveEnvironment({ issuer: issuer.origin, projectId: project.id, name: environmentName,
      initialKind: inferEnvironmentKind(name), createOnly: true });
    return { organization, project };
  }

  function renameWorkspaceParent(type: WorkspaceParent, session: Session, id: string, input: Input) {
    const name = workspaceName(input?.name);
    if (!name) fail(`invalid_${type}`);
    return mutate(session, async (tx, actor) => {
      const synthetic = id === `current-${type}`;
      const parent = await tx.workspaceParent(type, synthetic ? null : id, currentEnvironment);
      let target = parent?.id;
      if (synthetic) {
        if (parent) fail("not_found");
        target = (await registerImplicitEnvironment(tx))?.[type].id;
      } else if (parent && (type === "organization" || "organization" in parent && parent.organization.name === currentEnvironment.organizationName)) {
        const defaultName = type === "organization" ? currentEnvironment.organizationName : currentEnvironment.projectName;
        if (parent.name === defaultName) await registerImplicitEnvironment(tx);
        else if (name === defaultName && !await tx.hasEnvironment(issuer.origin)) fail(`${type}_exists`);
      }
      if (!target) fail("not_found");
      await tx.renameWorkspaceParent(type, target, name);
      await tx.audit(`workspace.${type}_updated`, memberSubject(actor.id), target);
    }, `${type}_exists`);
  }

  // Recheck the actor under the account lock before applying and auditing each change.
  function mutate<T>(session: Session, work: (tx: AdminTransaction, actor: { id: string; role: string }) => Promise<T>, conflictCode?: string) {
    return repository.transaction(async tx => {
      await tx.lockAccounts();
      const actor = session.tokenHash
        ? currentMember(await tx.readSession(session.tokenHash))
        : await tx.findActiveMember({ id: session.member.id, authVersion: session.member.authVersion });
      if (!actor) fail(session.tokenHash ? "unauthorized" : "environment_access_denied");
      return work(tx, actor);
    }, conflictCode ? new AdminError(conflictCode) : undefined);
  }

  const entraTenant = sharedSaml?.entraTenant;
  function connection(tenant: string, pem: string) {
    if (!microsoftTenantPattern.test(tenant) || !/^-----BEGIN CERTIFICATE-----[a-zA-Z0-9+/=\s]+-----END CERTIFICATE-----$/.test(pem)) fail("invalid_saml");
    try {
      return readSamlConfig({
        IDP_SAML_ENTRA_TENANT_ID: tenant, IDP_SAML_CERTIFICATE: pem,
        IDP_SAML_ENTITY_ID: "https://sts.windows.net/" + tenant + "/",
        IDP_SAML_SSO_URL: "https://login.microsoftonline.com/" + tenant + "/saml2",
      }, issuer)!;
    } catch { return fail("invalid_saml"); }
  }

  async function dashboardConnection() {
    if (!entraTenant || !sharedSaml) return null;
    const { method, certificate } = await settings.samlMethod(dashboardSamlMethod);
    const config = certificate ? connection(method?.tenantId ?? "", certificate) : sharedSaml;
    const enabled = Boolean(method?.enabled && method.tenantId === config.entraTenant);
    return { config, enabled, custom: Boolean(certificate), version: method?.version ?? "" };
  }

  async function adminSamlVersion() {
    const active = await dashboardConnection();
    return active?.enabled ? active.version : null;
  }

  async function issueSession(previousToken: string | undefined, identity: Parameters<AdminTransaction["findActiveMember"]>[0], avatar?: Uint8Array<ArrayBuffer> | null, samlVersion?: string) {
    const token = randomBytes(32).toString("base64url");
    return repository.transaction(async tx => {
      await tx.lockAccounts();
      if (samlVersion !== undefined) {
        const method = await tx.settings.getMethod(dashboardSamlMethod);
        if (!method?.enabled || method.version !== samlVersion || (!method.clientSecret && method.tenantId !== entraTenant)) return null;
      }
      const account = await tx.findActiveMember(identity);
      if (!account) return null;
      if (avatar) await tx.saveMemberAvatar(account.id, avatar);
      if (previousToken) await tx.deleteSession(hashToken(previousToken));
      const pending = Boolean(account.totp || account.credentialId);
      await tx.addSession({ pending, tokenHash: hashToken(token), memberId: account.id, authVersion: account.authVersion,
        expiresAt: new Date(Date.now() + (pending ? 300 : adminSessionSeconds) * 1000) });
      await tx.audit(pending ? "admin.mfa_requested" : "admin.sign_in", memberSubject(account.id));
      return token;
    });
  }

  async function emailTarget(input: Input, context: string) {
    const reset = input?.reset === true;
    if (!await emailCodes?.available()) fail("email_unavailable");
    let scope = "admin";
    if (reset) {
      if (await settings.enabled(dashboardPasswordMethod)) scope = "admin-reset";
      else if ((await repository.bootstrapPasswordState()).needsPassword) scope = "admin-bootstrap-reset";
      else fail("email_unavailable");
    }
    return { scope, context, email: input?.email };
  }

  let pendingMethods: ReturnType<typeof loadSignInMethods> | undefined;
  async function loadSignInMethods() {
    const [smtp, password, microsoft, google, saml] = await Promise.all([
      emailCodes?.available(), settings.enabled(dashboardPasswordMethod),
      repository.getMicrosoftDashboardMethod(), settings.enabled(dashboardExternalMethods.google), adminSamlVersion(),
    ]);
    const hasMicrosoft = Boolean(microsoft?.enabled && microsoft.tenantId && await repository.hasMicrosoftAdmin(microsoft.tenantId));
    const bootstrap = password ? null : await repository.bootstrapPasswordState();
    return { email: Boolean(smtp), password: password || Boolean(bootstrap?.active),
      reset: Boolean(smtp && (password || bootstrap?.needsPassword)), google, saml: Boolean(saml), microsoft: hasMicrosoft };
  }

  return {
    enterpriseStatus: repository.enterpriseStatus,
    directory: directoryActions(mutate, issuer),
    ...createInvitations({ mutate, repository, issuer, settings }),

    async passwordSignIn(input: Input, previousToken?: string) {
      const bootstrapOnly = !await settings.enabled(dashboardPasswordMethod);
      if (bootstrapOnly && !(await repository.bootstrapPasswordState()).active) fail("method_unavailable");
      const { account, busy } = await checkPassword(input?.email, input?.password, bootstrapOnly);
      if (busy) fail("busy");
      if (!account) fail("invalid_credentials");
      const token = await issueSession(previousToken, account);
      if (!token) fail("invalid_credentials");
      return token;
    },

    async startEmail(input: Input, context: string) {
      const target = await emailTarget(input, context);
      if (!await emailCodes.send(target)) fail("invalid_email");
    },

    async verifyEmail(input: Input, context: string | undefined, previousToken?: string) {
      const target = await emailTarget(input, context ?? "");
      const reset = input?.reset === true;
      if (reset && !validNewPassword(input?.password, input?.email)) fail("invalid_new_password");
      const account = context && await emailCodes.verify({ ...target, code: input?.code });
      if (!account) fail("invalid_code");
      if (!reset) {
        const token = await issueSession(previousToken, account);
        if (!token) fail("invalid_code");
        return token;
      }
      if (typeof input.password !== "string" || !await resetPassword(account, input.password)) fail("invalid_code");
      return null;
    },

    dashboardConnection,
    async dashboardSamlSettings() {
      const active = await dashboardConnection();
      if (!active) fail("method_unavailable");
      const { config, ...state } = active;
      const cert = new X509Certificate(config.idpCert);
      return { ...state, tenant: config.entraTenant, sharedTenant: entraTenant,
        entity: config.issuer, callback: config.callbackUrl,
        fingerprint: cert.fingerprint256, expiry: cert.validTo };
    },
    async saveDashboardSaml(session: Session, body: Input) {
      if (!entraTenant || typeof body.enabled !== "boolean" || typeof body.custom !== "boolean") fail("invalid_saml");
      const { enabled, custom } = body;
      const tenantId = custom ? String(body.tenant).trim().toLowerCase() : entraTenant;
      if (enabled && !await repository.hasMicrosoftAdmin(tenantId)) fail("unlinked_saml");
      return mutate(session, async (tx, actor) => {
        if (actor.role !== "admin") fail("environment_access_denied");
        const { method, certificate } = await settings.samlMethod(dashboardSamlMethod, tx.settings);
        if ((method?.version ?? "") !== body.version) fail("stale_saml");
        let clientSecret: string | undefined;
        if (custom) {
          const pem = typeof body.pem === "string" ? body.pem.trim() : "";
          clientSecret = connection(tenantId, pem || (method?.tenantId === tenantId && certificate) || "").idpCert;
          const cert = new X509Certificate(clientSecret);
          if ((enabled || pem) && !(Date.parse(cert.validFrom) <= Date.now() && Date.now() < Date.parse(cert.validTo))) fail("invalid_saml");
        }
        await settings.saveMethod(tx.settings, dashboardSamlMethod, { enabled, tenantId, clientSecret, clientId: null });
        await tx.audit("method.updated", memberSubject(actor.id), dashboardSamlMethod);
      });
    },
    async testSamlMember(microsoftIdentity: string) {
      return repository.transaction(async tx => Boolean(await tx.findActiveMember({ microsoftIdentity })));
    },
    async samlSignIn(microsoftIdentity: string, version: string) {
      const active = await dashboardConnection();
      if (!active?.enabled || !version || active.version !== version || !microsoftIdentity.startsWith(active.config.entraTenant + ":")) return null;
      return issueSession(undefined, { microsoftIdentity }, undefined, version);
    },

    signInMethods() {
      pendingMethods ??= loadSignInMethods().finally(() => { pendingMethods = undefined; });
      return pendingMethods;
    },

    async externalSignIn(name: string, claims: ExternalClaims, previousToken?: string) {
      let binding;
      if (name === "google" && claims?.email_verified === true) {
        const email = normalizeEmail(claims.email);
        if (!email) return null;
        binding = { googleIdentity: externalSubject(name, claims), email };
      } else if (name === "microsoft" && typeof claims?.tid === "string" && typeof claims.oid === "string"
          && microsoftTenantPattern.test(claims.tid) && microsoftTenantPattern.test(claims.oid)) {
        binding = { microsoftIdentity: `${claims.tid}:${claims.oid}`.toLowerCase() };
      } else return null;
      return issueSession(previousToken, binding, claims.avatar);
    },

    async authenticate(token: string | undefined, includeAvatar = false) {
      if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) fail("unauthorized");
      const tokenHash = hashToken(token);
      const record = await repository.readSession(tokenHash, includeAvatar);
      const member = currentMember(record);
      if (!record || !member) fail("unauthorized");
      return { tokenHash, member, pending: record.pending };
    },

    async authenticateEnvironmentActor(actor: string) {
      const email = normalizeEmail(actor);
      const member = email && await repository.readActiveMember(email);
      if (!member) fail("environment_access_denied");
      return { member };
    },

    signOut(session: DashboardSession) {
      return repository.transaction(async tx => {
        await tx.deleteSession(session.tokenHash);
        await tx.audit("admin.sign_out", memberSubject(session.member.id));
      });
    },

    accessPolicy: repository.accessPolicy,
    saveAccessPolicy: (session: Session, id: string, input: Input) => mutate(session, async (tx, actor) => {
      if (typeof input?.requireMfa !== "boolean" || !validNetworks(input.networks)) fail("invalid_networks");
      if (!await tx.saveAccessPolicy(id, { requireMfa: input.requireMfa, networks: [...new Set(input.networks)] })) fail("not_found");
      await tx.audit("app.access_policy", memberSubject(actor.id), id);
    }),
    networks: repository.networks,
    async saveNetworks(session: Session, scope: string, entries: unknown, address: Address | null) {
      if (!validNetworks(entries)) fail("invalid_networks");
      if (scope === "admin" && !permits(entries, address)) fail("ip_lockout");
      const networks = [...new Set(entries)];
      await mutate(session, async (tx, actor) => {
        await tx.saveNetworks(scope, networks);
        await tx.audit("team.ip_allowlist_updated", memberSubject(actor.id), scope);
      });
      return networks;
    },
    overview: () => repository.overview(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)),

    async accounts(page: number, query?: string, status?: string, directory?: UserFilters) {
      const size = directory?.dashboard ? 20 : pageSize;
      const offset = pageOffset(page, size);
      const search = query?.trim() ?? "";
      if (search.length > 254) fail("invalid_search");
      if (status && !["active", "disabled"].includes(status)) fail("invalid_user_filter");
      if (directory) {
        const { organization, excludeOrganization, direction, role } = directory;
        if (excludeOrganization && (organization || !organizationIdPattern.test(excludeOrganization))) fail("invalid_user_filter");
        if (directory.membershipStatus && (!organization || organization === "none" || !["active", "disabled"].includes(directory.membershipStatus))) fail("invalid_user_filter");
        if (role && (!organization || organization === "none" || !rolePattern.test(role))) fail("invalid_user_filter");
        if (organization && organization !== "none" && !organizationIdPattern.test(organization)) fail("invalid_user_filter");
        if (direction && !["asc", "desc"].includes(direction)) fail("invalid_user_sort");
      }
      const sort = directory?.sort || undefined;
      if (sort !== undefined && sort !== "name" && sort !== "sign-ins" && sort !== "last-sign-in" && sort !== "created") fail("invalid_user_sort");
      const rows = await repository.listAccounts(offset, search, status, directory && {
        subject: directory.subject, provider: directory.provider, excludeOrganization: directory.excludeOrganization,
        membershipStatus: directory.membershipStatus, organization: directory.organization, role: directory.role, sort, ascending: directory.direction === "asc",
        dashboard: directory.dashboard,
      });
      const sessions = directory?.dashboard && directory.subject && rows.length && directory.sessionPage !== undefined
        ? await repository.accountSessions(directory.subject, pageOffset(directory.sessionPage, size), size + 1, !!directory.showDevice) : [];
      return { sessions: sessions.slice(0, size), hasMoreSessions: sessions.length > size, accounts: rows.slice(0, size), hasMore: rows.length > size };
    },

    async auditEvents(cursor?: string, scope?: string, options: Record<string, string> = {}) {
      const { subject, organizationId: organization, action } = options;
      const actor = options.actor?.trim();
      const actorId = options.actorId?.trim();
      const target = options.target?.trim();
      const q = options.q?.trim();
      if ([actor, actorId, target, q].some(text => text && ((!organization && !subject) || text.length > 254 || text.includes("\0")))) {
        fail("invalid_audit_scope");
      }
      const from = options.from ? new Date(options.from) : undefined;
      const to = options.to ? new Date(options.to) : undefined;
      if ((action && !/^[\w.-]{1,80}$/.test(action)) || (from && !Number.isFinite(+from)) || (to && !Number.isFinite(+to))) fail("invalid_audit_scope");
      if (from && to && from >= to) fail("invalid_audit_scope");
      if (organization && (scope || !organizationIdPattern.test(organization))) fail("invalid_audit_scope");
      if (subject && (subject.length > 1024 || subject.includes("\0") || organization || scope)) fail("invalid_audit_scope");
      if (scope !== undefined && scope !== "team") fail("invalid_audit_scope");
      if (cursor && !/^[a-f\d-]{36}$/i.test(cursor)) fail("invalid_cursor");
      const events = await repository.listAuditEvents(cursor, pageSize + 1, scope, { subject, organization, action, actor, actorId, target, q, from, to });
      const page = events.slice(0, pageSize);
      const memberIds = new Set<string>();
      const localIds = new Set<string>();
      const externalIds = new Set<string>();
      for (const { actor, action } of page) {
        if (actor?.startsWith("member:")) memberIds.add(actor.slice("member:".length));
        else if (actor?.startsWith("password:")) {
          const id = actor.slice("password:".length);
          localIds.add(id);
          // Older dashboard sign-ins recorded password subjects before members had their own store.
          if (action === "admin.sign_in") memberIds.add(id);
        } else if (actor && /^(microsoft|google|saml):/.test(actor)) externalIds.add(actor);
      }
      const [localActors, externalActors, members] = await repository.lookupActors(localIds, externalIds, memberIds);
      const actorLabels = new Map([
        ...members.map(({ id, email }) => [memberSubject(id), email] as const),
        ...localActors.map(({ id, email }) => [passwordSubject(id), email] as const),
        ...externalActors.map(({ id, email, name }) => [id, email || name || id] as const),
      ]);
      return {
        events: page.map(event => {
          const actor = event.action === "admin.sign_in" && event.actor?.startsWith("password:")
            ? memberSubject(event.actor.slice("password:".length)) : event.actor;
          return { ...event, actorLabel: actorLabels.get(actor ?? "") ?? actorLabels.get(event.actor ?? "") ?? event.actor };
        }),
        next: events.length > pageSize ? page.at(-1)?.id : null,
      };
    },

    async workspace() {
      const [organizations, activeAdminCount] = await Promise.all([repository.listOrganizations(), repository.countActiveAdmins()]);
      for (const organization of organizations) {
        for (const project of organization.projects) {
          const active = project.environments.find(environment => environment.issuer === issuer.origin);
          if (active) return { currentIssuer: issuer.origin, organizations, activeAdminCount,
            currentEnvironment: { organizationName: organization.name, projectName: project.name, name: active.name, kind: active.kind } };
        }
      }
      return { currentIssuer: issuer.origin, currentEnvironment: { ...currentEnvironment, kind: inferEnvironmentKind(currentEnvironment.name) },
        organizations, activeAdminCount };
    },

    renameOrganization: (session: Session, id: string, input: Input) => renameWorkspaceParent("organization", session, id, input),
    renameProject: (session: Session, id: string, input: Input) => renameWorkspaceParent("project", session, id, input),

    async updateEnvironment(session: Session, input: Input) {
      const originalIssuer = environmentOrigin(input?.originalIssuer, issuer);
      const name = workspaceName(input?.name) ?? fail("invalid_environment");
      if (Object.keys(input).length !== 2) fail("invalid_environment");
      return mutate(session, async (tx, actor) => {
        const registered = originalIssuer === issuer.origin && await registerImplicitEnvironment(tx, name);
        if (originalIssuer !== issuer.origin && name === currentEnvironment.name) {
          const project = await tx.environmentProject(originalIssuer);
          if (project && await isImplicitProject(tx, project.organization.name, project.name)) fail("environment_exists");
        }
        if (!registered && !await tx.renameEnvironment(originalIssuer, name)) fail("not_found");
        await tx.audit("workspace.environment_updated", memberSubject(actor.id), originalIssuer);
      }, "environment_exists");
    },

    async createProject(session: Session, input: Input) {
      const organizationName = workspaceName(input?.organizationName);
      const projectName = workspaceName(input?.projectName);
      if (!organizationName || !projectName) fail("invalid_project");
      return mutate(session, async (tx, actor) => {
        if (await isImplicitProject(tx, organizationName, projectName)) fail("project_exists");
        const organization = await tx.ensureOrganization(organizationName);
        const project = await tx.createProject(organization.id, projectName);
        await tx.audit("workspace.project_created", memberSubject(actor.id), project.name);
        return project;
      }, "project_exists");
    },

    async saveEnvironment(session: Session, input: Input) {
      const { organizationName, projectName, name, kind, createOnly, origin } = readEnvironment(input, issuer);
      return mutate(session, async (tx, actor) => {
        if (origin !== issuer.origin && name === currentEnvironment.name && await isImplicitProject(tx, organizationName, projectName)) {
          fail("environment_exists");
        }
        const organization = await tx.ensureOrganization(organizationName);
        const project = await tx.ensureProject(organization.id, projectName);
        await tx.saveEnvironment({ issuer: origin, projectId: project.id, name, kind, initialKind: kind ?? inferEnvironmentKind(name), createOnly });
        await tx.audit("workspace.environment_saved", memberSubject(actor.id), origin);
        return createOnly;
      }, "environment_exists");
    },

    async customerOrganizations(page: number, term?: string, users?: string, options: Record<string, string> = {}, size = pageSize) {
      if (users && !["assigned", "empty"].includes(users)) fail("invalid_user_filter");
      for (const provider of [options.ssoProvider, options.syncProvider]) {
        if (provider && provider !== "entra") fail("invalid_user_filter");
      }
      for (const status of [options.sso, options.sync]) {
        if (status && !["enabled", "disabled", "inactive", "unset"].includes(status)) fail("invalid_user_filter");
      }
      const search = (term ?? "").trim();
      if (search.length > 254) fail("invalid_search");
      const days = Number(options.days);
      const since = options.from ? new Date(options.from) : [7, 14, 30, 90].includes(days) ? new Date(Date.now() - days * 86400000) : undefined;
      const until = options.to ? new Date(options.to) : undefined;
      if ((since && !Number.isFinite(+since)) || (until && !Number.isFinite(+until)) || (since && until && since >= until)) fail("invalid_user_filter");
      const rows = await repository.listCustomerOrganizations(pageOffset(page, size), size + 1, search, domainToASCII(search), users, { ...options, since, until });
      return {
        organizations: rows.slice(0, size).map(({ _count, ...organization }) => ({
          ...organization, memberCount: _count.members + _count.externalMembers,
        })),
        hasMore: rows.length > size,
      };
    },

    deleteEmptyOrganization: (session: Session, id: string, name: unknown) => mutate(session, async (tx, actor) => {
      if (!organizationIdPattern.test(id) || typeof name !== "string" || !(await tx.deleteEmptyOrganization(id, name)).count) fail("organization_in_use");
      await tx.audit("customer_organization.deleted", memberSubject(actor.id), id);
    }),

    saveCustomerOrganization: (session: Session, body: Input, id?: string) => {
      const name = workspaceName(body?.name);
      if (!name) fail("invalid_customer_organization");
      const domains = customerDomains(body?.domains ?? []);
      const externalId = body?.externalId ?? "";
      if (typeof externalId !== "string" || externalId.trim().length > 64 || /[\u0000-\u001f\u007f]/.test(externalId)) {
        fail("invalid_organization_external_id");
      }
      return mutate(session, async (tx, actor) => {
        if (id !== undefined) {
          if (!organizationIdPattern.test(id)) fail("not_found");
          if (!domains.length && await tx.directory.customerOrganization.findFirst({
            where: { id, jitEnabled: true, OR: [{ originConnection: null }, { originConnection: false }] }, select: { id: true },
          })) fail("jit_domain_required");
          if (!(await tx.updateCustomerOrganization(id, { name, domains, externalId: externalId.trim() || null })).count) fail("not_found");
          await tx.audit("customer_organization.updated", memberSubject(actor.id), id);
          return { id, name };
        }
        const organization = await tx.createCustomerOrganization({ name, domains, externalId: externalId.trim() || null });
        await tx.audit("customer_organization.created", memberSubject(actor.id), organization.id);
        return organization;
      }, "organization_external_id_exists");
    },

    ...dashboardDetails(mutate, memberSubject),
    ...organizationAccess({ mutate, memberSubject }),
    ...organizationPolicies(mutate),

    listClients: (includeAccess = false) => repository.listClients(includeAccess),

    clientCredentialPreviews: () => settings.clientCredentialPreviews(),

    clientCredentials: (session: Session, id: string) => mutate(session, async (tx, actor) => {
      const credentials = await settings.clientCredentials(tx.settings, id);
      if (!credentials) fail("not_found");
      await tx.audit("client.credentials_accessed", memberSubject(actor.id), id);
      return credentials;
    }),

    async createClient(session: Session, body: Input) {
      const values = clientValues(body, issuer);
      const id = body.id === undefined ? `client_${randomBytes(18).toString("base64url")}`
        : typeof body.id === "string" ? body.id.trim() : "";
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(id)) fail("invalid_client");
      return mutate(session, async (tx, actor) => {
        const secret = await settings.newClient(tx.settings, { id, ...values });
        await tx.audit("client.created", memberSubject(actor.id), id);
        return values.redirectUris.length ? { clientId: id, secret } : { clientId: id };
      }, "client_exists");
    },

    ...scopedKeyActions(repository, mutate),
    listApiKeys: () => repository.listApiKeys(),

    revokeApiKey: (session: Session, id: string) => mutate(session, async (tx, actor) => {
      if (!await tx.revokeApiKey(id)) fail("not_found");
      await tx.audit("api_key.revoked", memberSubject(actor.id), id);
    }),

    async authenticateApiKey(key?: string) {
      if (!key || !/^aqk_[A-Za-z0-9_-]{43}$/.test(key) || !await repository.hasApiKey(hashToken(key))) fail("unauthorized");
    },

    environmentReadAllowed: (id: string) => settings.environmentReadAllowed(id),

    async updateClient(session: Session, id: string, input: Input) {
      if (input?.accessMode !== undefined || input?.organizationIds !== undefined) {
        return mutate(session, (tx, actor) => changeClientAccess(tx, memberSubject(actor.id), id, input));
      }
      const values = clientValues(input, issuer, false);
      return mutate(session, async (tx, actor) => {
        const current = await tx.clientConfiguration(id);
        if (!current) fail("not_found");
        checkSessionPolicy({ ...current, ...values });
        if (values.environmentReadAccess && !current.redirectUris.length && !values.redirectUris?.length) fail("invalid_client");
        await tx.updateClient(id, { ...values, ...(values.redirectUris?.length && { draft: false }) });
        if (values.environmentReadAccess !== undefined) {
          if (!values.environmentReadAccess) {
            await tx.discardEnvironmentTokens(id);
            await tx.directory.scopedApiKey.updateMany({ where: { clientId: id, revokedAt: null,
              permissions: { hasSome: ["users:read", "organizations:read", "applications:read"] } }, data: { revokedAt: new Date() } });
          }
          await tx.audit(values.environmentReadAccess ? "client.environment_access_enabled" : "client.environment_access_disabled", memberSubject(actor.id), id);
        }
        if (Object.keys(values).some(key => key !== "environmentReadAccess")) await tx.audit("client.updated", memberSubject(actor.id), id);
        const redirects = values.redirectUris;
        if (redirects && current.redirectUris.some(uri => !redirects.includes(uri))) {
          await tx.discardPendingAuthorizations(id);
        }
      });
    },

    rotateSecret: (session: Session, id: string, overlap: boolean) => mutate(session, async (tx, actor) => {
      const secret = await settings.rotateSecret(tx.settings, id, overlap);
      if (secret === false) fail("rotation_pending");
      if (!secret) fail("not_found");
      await tx.audit(overlap ? "client.secret_overlap" : "client.secret_rotated", memberSubject(actor.id), id);
      return secret;
    }),

    async listMethods() {
      const configured = await repository.listMethods(editableMethods);
      return editableMethods.filter(id => id !== dashboardSamlMethod || entraTenant).map(id => {
        const current = configured.find(method => method.id === id);
        const provider = externalProvider(id);
        return { id, enabled: id === dashboardSamlMethod ? Boolean(current?.enabled && (current.clientSecret || current.tenantId === entraTenant)) : current?.enabled ?? id === "email", clientId: current?.clientId ?? "",
          tenantId: current?.tenantId ?? "", hasSecret: Boolean(current?.clientSecret),
          callbackUrl: provider ? issuerId(externalIssuer) + `/sign-in/${provider}/callback` : null };
      });
    },

    methodSecretPreview(id: string) {
      if (!externalProvider(id)) fail("not_found");
      return settings.methodSecretPreview(id);
    },

    async saveMethod(session: Session, id: string, body: Input) {
      const values = methodValues(id, body);
      if (id === dashboardSamlMethod) fail("invalid_method");
      return mutate(session, async (tx, actor) => {
        if (!await settings.saveMethod(tx.settings, id, values)) fail("invalid_method");
        await tx.audit("method.updated", memberSubject(actor.id), id);
      });
    },

    graphMailSettings: () => settings.graphMailSettings(),
    smtpSettings: () => settings.smtpSettings(),
    emailProviders: () => settings.emailProviders(),
    saveEmailProvider: (session: Session, id: string, input: Input) => mutate(session, async (tx, actor) => {
      if (!await settings.saveEmailProvider(tx.settings, id, input)) fail("invalid_email_provider");
      await tx.audit("email.provider_saved", memberSubject(actor.id), id);
    }),
    selectEmailProvider: (session: Session, input: Input) => mutate(session, async (tx, actor) => {
      if ((input?.id !== null && typeof input?.id !== "string") || !await settings.selectEmailProvider(tx.settings, input.id)) fail("invalid_email_provider");
      await tx.audit("email.provider_selected", memberSubject(actor.id), input.id);
    }),
    async testEmailProvider(session: Session, id?: string) {
      const accepted = await settings.testEmailProvider(id, session.member.email).catch(() => fail("email_test_failed"));
      if (!accepted) fail("invalid_email_provider");
    },
    async checkGraphMail() {
      if (!await settings.verifyGraphMail().catch(() => false)) fail("graph_mail_auth_failed");
    },
    async checkSmtp() {
      if (!await settings.verifySmtp().catch(() => false)) fail("smtp_unreachable");
    },
    saveGraphMail: (session: Session, input: Input) => mutate(session, async (tx, actor) => {
      if (!await settings.saveGraphMail(tx.settings, input)) fail("invalid_graph_mail");
      await tx.audit("graph_mail.updated", memberSubject(actor.id));
    }),
    saveSmtp: (session: Session, input: Input) => mutate(session, async (tx, actor) => {
      if (!await settings.saveSmtp(tx.settings, input)) fail("invalid_smtp");
      await tx.audit("smtp.updated", memberSubject(actor.id));
    }),

    async teamMembers(page: number, { q, status, role }: { q?: string; status?: string; role?: string } = {}) {
      const search = q?.trim() ?? "";
      if (search.length > 254) fail("invalid_search");
      if ((status !== undefined && !["active", "disabled"].includes(status)) ||
          (role !== undefined && !["admin", "viewer"].includes(role))) fail("invalid_member_filter");
      const rows = await repository.listMembers(pageOffset(page), pageSize + 1, search, status, role);
      return { members: rows.slice(0, pageSize), hasMore: rows.length > pageSize };
    },

    async createMember(session: Session, input: Input) {
      const email = normalizeEmail(input?.email);
      if (!email) fail("invalid_email");
      const displayName = memberDisplayName(input.displayName ?? null);
      await mutate(session, async (tx, actor) => {
        const role = input.role ?? "admin";
        if (role !== "admin" && role !== "viewer") fail("invalid_member_filter");
        const member = await tx.createMember(email, displayName, role);
        await tx.audit("team.member_created", memberSubject(actor.id), memberSubject(member.id));
      }, "member_exists");
      if (input.sendInvitation !== true) return { ok: true };
      // Notify the member only once their access is committed.
      try {
        await settings.sendMemberInvitation(email, issuer.origin);
        return { ok: true, invitationDelivery: "sent" };
      } catch {
        return { ok: true, invitationDelivery: "failed" };
      }
    },

    updateProfile: (session: Session, input: Input) => mutate(session, async (tx, actor) => {
      const displayName = memberDisplayName(input?.displayName);
      await tx.updateMemberProfile(actor.id, displayName);
      await tx.audit("team.profile_updated", memberSubject(actor.id), memberSubject(actor.id));
    }),

    async createAccount(session: Session, input: Input) {
      const email = normalizeEmail(input?.email);
      if (!email) fail("invalid_email");
      return mutate(session, async (tx, actor) => {
        const account = await tx.createAccount(email, await profileValues(tx, input));
        const id = passwordSubject(account.id);
        await tx.audit("account.created", memberSubject(actor.id), id);
        return { ok: true, id };
      }, "email_exists");
    },

    disableAccount: (session: Session, subject: string) => mutate(session, async (tx, actor) => {
      if (!await tx.setAccountDisabled(subject, new Date())) fail("account_inactive");
      await tx.revokeAccess(subject);
      await tx.audit("account.disabled", memberSubject(actor.id), subject);
    }),

    enableAccount: (session: Session, subject: string) => mutate(session, async (tx, actor) => {
      const id = subject.startsWith("password:") ? subject.slice("password:".length) : null;
      if (id !== null && await tx.isDirectoryManaged(id)) fail("directory_managed");
      if (!await tx.setAccountDisabled(subject, null)) fail("account_not_disabled");
      await tx.revokeAccess(subject);
      if (id !== null) await tx.clearEmailCodes(id);
      await tx.audit("account.enabled", memberSubject(actor.id), subject);
    }),

    revokeSessions: (session: Session, subject: string) => mutate(session, async (tx, actor) => {
      if (!await tx.invalidateActiveAccount(subject)) fail("account_inactive");
      await tx.revokeAccess(subject);
      await tx.audit("account.sessions_revoked", memberSubject(actor.id), subject);
    }),
  };
}
