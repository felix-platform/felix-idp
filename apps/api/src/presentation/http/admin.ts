import type { Next } from "hono";
import { dashboardSignInComplete } from "../../domain/dashboard-paths.ts";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { ExternalClaims } from "../../application/external-login.ts";
import type { ExternalProvider } from "../../domain/login-methods.ts";
import type { HandlerConfig } from "./issuer-router.ts";
import { readJsonObject, type HttpContext, type HttpEnv } from "./context.ts";
import { issuerId } from "../../domain/issuer.ts";
import { randomBytes } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { adminSessionSeconds, type AdminService } from "../../application/admin.ts";
import { AdminError } from "../../application/admin-error.ts";
import { emailCodeResendSeconds } from "../../application/email-code.ts";
import { dashboardLoginMethods, externalMethods } from "../../domain/login-methods.ts";
import { authenticateEnvironmentRequest, callEnvironment, selectedEnvironment } from "../../infrastructure/auth/admin-environments.ts";
import { samlLifetimeMs } from "../../application/saml-login.ts";
import { signInHint } from "./sign-in-hint.ts";

type Environments = NonNullable<HandlerConfig["adminEnvironments"]>;
type Resources = Pick<HandlerConfig, "issuer"> & { service: AdminService };
type AdminOptions = Resources & Pick<HandlerConfig, "adminEnvironments" | "projects" | "resolveEnvironment" | "security" | "samlLogin"> & {
  beginExternalLogin(c: HttpContext, name: ExternalProvider): Promise<Response>;
};

const statusCodes: Record<string, ContentfulStatusCode> = {
  email_test_failed: 502,
  method_unavailable: 503, email_unavailable: 503, busy: 429, unauthorized: 401, invalid_credentials: 401, invalid_code: 401,
  environment_access_denied: 403, environment_not_found: 404, environment_unavailable: 502,
  invitation_not_pending: 404, invitation_exists: 409, invitation_role_in_use: 409, invitation_resend_wait: 429,
  invitation_code_unavailable: 429, ip_denied: 403,
  not_found: 404, account_inactive: 404, account_not_disabled: 404,
  organization_in_use: 409, organization_exists: 409, organization_external_id_exists: 409, project_exists: 409, environment_exists: 409, current_issuer_readonly: 409,
  client_exists: 409, email_exists: 409, user_external_id_exists: 409, client_in_use: 409,
  directory_managed: 409, member_email_mismatch: 400, member_exists: 409, member_not_found: 404,
};
export const environmentDataPath = "/api/v1";

function withAvatar<T extends { avatar?: Uint8Array | null }>({ avatar, ...profile }: T) {
  return { ...profile, avatarUrl: avatar ? `data:image/webp;base64,${Buffer.from(avatar).toString("base64")}` : null };
}

export function adminError(error: Error, c: HttpContext) {
  if (!(error instanceof AdminError)) throw error;
  return c.json({ error: error.message }, statusCodes[error.message] ?? 400);
}

function workspaceContext(workspace: Awaited<ReturnType<AdminService["workspace"]>>, environments: Environments["environments"],
  defaultIssuer: string, includeLocal: boolean, requested?: string) {
  if (!environments) return workspace;
  const consoleIssuer = workspace.currentIssuer;
  const consoleEnvironment = workspace.currentEnvironment;
  const managedEnvironments = [...environments.values()].map(({ issuer, name, kind }) => ({ issuer, name, kind }));
  const context = { ...workspace, consoleIssuer, consoleEnvironment, managedEnvironments, defaultIssuer, includeLocal };
  if (includeLocal && requested === consoleIssuer) return context;
  const selected = environments.get(requested ?? defaultIssuer) ?? environments.get(defaultIssuer);
  if (!selected) return context;
  for (const organization of workspace.organizations) {
    for (const project of organization.projects) {
      const registered = project.environments.find(environment => environment.issuer === selected.issuer);
      if (registered) {
        return { ...context, currentIssuer: selected.issuer,
          currentEnvironment: { organizationName: organization.name, projectName: project.name, name: registered.name, kind: registered.kind } };
      }
    }
  }
  return { ...context, currentIssuer: selected.issuer,
    currentEnvironment: { ...consoleEnvironment, name: selected.name, kind: selected.kind } };
}

export function createAdminApi({ projects, resolveEnvironment, security, service, issuer, beginExternalLogin, samlLogin, adminEnvironments = {} }: AdminOptions) {
  const { environments, inboundToken, defaultIssuer = issuerId(issuer), includeLocal = defaultIssuer === issuer.origin } = adminEnvironments;
  const api = new Hono<HttpEnv>();
  const secure = issuer.protocol === "https:";
  const cookieName = secure ? "__Secure-aiquis-idp-admin" : "aiquis-idp-admin";
  const cookieOptions = { path: "/admin", secure, httpOnly: true, sameSite: "Strict" as const };
  const adminHint = signInHint("/admin/api", secure);
  const emailCookie = secure ? "__Secure-aiquis-idp-admin-email" : "aiquis-idp-admin-email";
  const emailCookieOptions = { ...cookieOptions, path: "/admin/api", maxAge: 300 };
  const emailContext = (c: HttpContext) => {
    const value = getCookie(c, emailCookie);
    return /^[\w-]{43}$/.test(value ?? "") ? value : undefined;
  };
  const session = (c: HttpContext) => c.get("adminSession");
  const remember = (c: HttpContext, token: string, method: string) => {
    setCookie(c, cookieName, token, { ...cookieOptions, maxAge: adminSessionSeconds });
    adminHint.remember(c, method);
  };

  api.onError(adminError);
  const standardLimit = bodyLimit({ maxSize: 4096 });
  const credentialLimit = bodyLimit({ maxSize: 32768 });
  api.use("*", (c, next) => ["/admin/api/security/finish", "/admin/api/team/saml"].includes(c.req.path)
    ? credentialLimit(c, next) : standardLimit(c, next), async (c, next) => {
    if (c.req.method !== "GET" && c.req.header("Origin") !== issuer.origin) return c.json({ error: "forbidden" }, 403);
    return next();
  });

  api.post("/session", async c => {
    const token = await service.passwordSignIn(await readBody(c), getCookie(c, cookieName));
    remember(c, token, "password");
    return c.json({ ok: true });
  });

  api.post("/email/start", async c => {
    const context = emailContext(c) ?? randomBytes(32).toString("base64url");
    await service.startEmail(await readBody(c), context);
    setCookie(c, emailCookie, context, emailCookieOptions);
    return c.json({ ok: true, resendAfterSeconds: emailCodeResendSeconds });
  });

  api.post("/email/verify", async c => {
    const token = await service.verifyEmail(await readBody(c), emailContext(c), getCookie(c, cookieName));
    if (token) remember(c, token, "email");
    deleteCookie(c, emailCookie, { ...cookieOptions, path: "/admin/api" });
    return c.json({ ok: true });
  });

  api.get("/login-methods", async c => c.json({ ...await service.signInMethods(), ...adminHint.read(c) }));
  const samlCookie = secure ? "__Host-aiquis-idp-dashboard-saml" : "aiquis-idp-dashboard-saml";
  const samlOptions = { path: "/", secure, httpOnly: true, sameSite: secure ? "None" : "Lax" } as const;
  api.post("/saml", c => beginSaml(c, false));
  async function beginSaml(c: HttpContext, test: boolean) {
    const active = await service.dashboardConnection();
    if (!active?.enabled || !samlLogin) return c.redirect("/?error=saml", 303);
    const { relay, location } = await samlLogin.beginAdmin(test ? "test:" + active.version : active.version, active.config);
    setCookie(c, test ? samlCookie + "-test" : samlCookie, relay, { ...samlOptions, maxAge: samlLifetimeMs / 1000 });
    return c.redirect(location, 303);
  }

  async function finishAdminSaml(c: HttpContext, relay: string, response: string) {
    const test = getCookie(c, samlCookie + "-test") === relay;
    if (!samlLogin || (!test && getCookie(c, samlCookie) !== relay)) return c.redirect("/?error=saml", 303);
    deleteCookie(c, test ? samlCookie + "-test" : samlCookie, samlOptions);
    const active = await service.dashboardConnection();
    if (!active?.enabled) return c.redirect("/?error=saml", 303);
    const verified = await samlLogin.verifyAdmin(relay, response, active.config);
    if (test) {
      if (!verified || verified.version !== "test:" + active.version) return c.text("SSOの検証に失敗しました。接続設定と署名証明書を確認してください。", 400);
      if (!await service.testSamlMember(verified.microsoftIdentity)) return c.text("署名を確認しました。このアカウントは有効な管理メンバーに連携されていません。", 403);
      return c.text("SSOの接続テストに成功しました。署名と管理メンバーの連携を確認しました。このタブを閉じてください。");
    }
    const token = verified && await service.samlSignIn(verified.microsoftIdentity, verified.version);
    if (!token) return c.redirect("/?error=saml", 303);
    remember(c, token, "saml");
    return c.redirect(dashboardSignInComplete, 303);
  }

  for (const name of externalMethods) api.post(`/${name}`, c => beginExternalLogin(c, name));
  async function finishExternalLogin(c: HttpContext, name: ExternalProvider, claims: ExternalClaims | null) {
    if (!claims) return c.redirect(`/?error=${name}`, 303);
    const token = await service.externalSignIn(name, claims, getCookie(c, cookieName));
    if (!token) return c.redirect(`/?error=${name}`, 303);
    remember(c, token, name);
    return c.redirect(dashboardSignInComplete, 303);
  }

  api.use("*", async (c, next) => {
    const path = c.req.path.slice("/admin/api".length);
    const includeAvatar = path === "/session" && c.req.method === "GET";
    c.set("adminSession", await service.authenticate(getCookie(c, cookieName), includeAvatar));
    const { pending, member } = session(c);
    if (path === "/session" && ["GET", "DELETE"].includes(c.req.method)) return next();
    if (path === "/security" || /^\/security\/(begin|finish|send-code)$/.test(path)) return next();
    if (pending) return c.json({ error: "unauthorized" }, 401);
    if (member.role !== "admin") {
      const read = c.req.method === "GET" && /^\/(workspace|team\/members|(environment\/)?(overview|accounts|account-emails|organizations|audit|clients|methods|enterprise|invitations))$/.test(path);
      if (!read && path !== "/team/profile") {
        return c.json({ error: "environment_access_denied" }, 403);
      }
    }
    return next();
  });

  async function selectedService(c: HttpContext, next: Next) {
    const requested = selectedEnvironment(c.req) ?? defaultIssuer;
    if (requested !== issuerId(issuer)) {
      const target = await resolveEnvironment?.(requested);
      if (!target) return c.json({ error: "environment_not_found" }, 404);
      c.set("environmentTarget", target);
    }
    return next();
  }

  for (const scope of ["admin", "app"]) {
    const path = "/team/ip-allowlist/" + scope;
    if (scope === "app" && projects) api.use(path, selectedService);
    const provider = (c: HttpContext) => c.get("environmentTarget")?.service ?? service;
    api.get(path, async c => c.json({
      networks: await provider(c).networks(scope), currentIp: c.get("clientIp")?.toString() ?? null,
    }));
    api.put(path, async c => {
      const input = await readBody(c);
      const networks = await provider(c).saveNetworks(session(c), scope, input?.networks, c.get("clientIp"));
      return c.json({ networks, currentIp: c.get("clientIp")?.toString() ?? null });
    });
  }

  api.get("/security", async c => c.json(await security(session(c), "status")));
  for (const action of ["send-code", "begin", "finish", "role", "reset-mfa", "revoke-access"]) {
    api.post("/security/" + action, async c => {
      const result = await security(session(c), action, await readBody(c));
      if ("error" in result) return c.json(result, 400);
      if (!("token" in result) || !result.token) return c.json(result);
      setCookie(c, cookieName, result.token, { ...cookieOptions, maxAge: adminSessionSeconds });
      return c.json({ ok: true, codes: result.codes });
    });
  }

  api.get("/session", c => {
    if (session(c).pending) return c.json({ pending: true });
    const { id, email, displayName, role, avatar } = session(c).member;
    return c.json(withAvatar({ id: `member:${id}`, email, displayName, role, avatar }));
  });

  api.delete("/session", async c => {
    await service.signOut(session(c));
    deleteCookie(c, cookieName, cookieOptions);
    return c.json({ ok: true });
  });

  api.post("/team/saml/test", c => beginSaml(c, true));
  api.get("/team/saml", async c => c.json(await service.dashboardSamlSettings()));
  api.put("/team/saml", async c => {
    await service.saveDashboardSaml(session(c), await readBody(c));
    return c.json({ ok: true });
  });

  api.patch("/team/profile", async c => {
    await service.updateProfile(session(c), await readBody(c));
    return c.json({ ok: true });
  });
  api.get("/team/members", async c => {
    const { page = "1", q, status, role } = c.req.query();
    const { members, hasMore } = await service.teamMembers(Number(page), { q, status, role });
    return c.json({ members: members.map(withAvatar), hasMore });
  });
  api.post("/team/members", async c => c.json(await service.createMember(session(c), await readBody(c)), 201));
  const workspaceService = projects ?? service;
  api.get("/workspace", async c => {
    if (projects) return c.json(await projects.workspace(selectedEnvironment(c.req), session(c).member.role === "admin"));
    const workspace = await service.workspace();
    if (adminEnvironments.projectOnly) {
      const { organizationName, projectName } = workspace.currentEnvironment;
      const organization = workspace.organizations.find(item => item.name === organizationName);
      const project = organization?.projects.find(item => item.name === projectName);
      return c.json({
        projectOnly: true,
        linkedProjects: adminEnvironments.linkedProjects,
        currentIssuer: issuer.origin,
        currentEnvironment: { organizationName, projectName },
        activeAdminCount: workspace.activeAdminCount,
        organizations: [{
          id: organization?.id ?? "current-organization", name: organizationName,
          projects: [{ id: project?.id ?? "current-project", name: projectName, environments: [] }],
        }],
      });
    }
    return c.json(workspaceContext(workspace, environments, defaultIssuer, includeLocal, selectedEnvironment(c.req)));
  });
  api.patch("/workspace/organizations/:id", async c => {
    await workspaceService.renameOrganization(session(c), c.req.param("id"), await readBody(c));
    return c.json({ ok: true });
  });
  api.patch("/workspace/projects/:id", async c => {
    await workspaceService.renameProject(session(c), c.req.param("id"), await readBody(c));
    return c.json({ ok: true });
  });
  api.patch("/workspace/environments", async c => {
    if (adminEnvironments.projectOnly) return c.notFound();
    await workspaceService.updateEnvironment(session(c), await readBody(c));
    return c.json({ ok: true });
  });
  api.post("/workspace/projects", async c => {
    if (adminEnvironments.projectOnly) return c.notFound();
    const project = await workspaceService.createProject(session(c), await readBody(c));
    return c.json({ project }, 201);
  });
  api.post("/workspace/environments", async c => {
    if (adminEnvironments.projectOnly) return c.notFound();
    const created = await workspaceService.saveEnvironment(session(c), await readBody(c));
    if (projects) return c.json({ environment: created }, 201);
    return c.json({ ok: true }, created ? 201 : 200);
  });

  const resources = createEnvironmentApi({ service, issuer });
  api.use("/environment/*", async (c, next) => {
    if (projects) {
      c.set("environmentOnly", true);
      return selectedService(c, next);
    }
    const requested = selectedEnvironment(c.req) ?? defaultIssuer;
    if (includeLocal && requested === issuer.origin) {
      c.set("environmentOnly", true);
      return next();
    }
    const target = environments?.get(requested);
    if (!target) return c.json({ error: "environment_not_found" }, 404);
    const path = c.req.path.slice("/admin/api/environment".length);
    const { status, content } = await callEnvironment(target, c.req, path, session(c).member);
    return c.json(content, status as ContentfulStatusCode);
  });
  api.route("/environment", resources);
  // A client specifying a managed issuer must never silently use the original
  // issuer via a legacy, unprefixed resource URL.
  if (projects) api.use("*", (c, next) => {
    if (!selectedEnvironment(c.req)) return next();
    c.set("environmentOnly", true);
    return selectedService(c, next);
  });
  api.route("/", resources);

  const internal = new Hono<HttpEnv>();
  if (inboundToken) {
    internal.onError(adminError);
    internal.use("*", bodyLimit({ maxSize: 4096 }), async (c, next) => {
      c.header("Cache-Control", "no-store");
      const actor = authenticateEnvironmentRequest(c.req, inboundToken);
      if (!actor) return c.json({ error: "unauthorized" }, 401);
      c.set("environmentActor", await service.authenticateEnvironmentActor(actor));
      c.set("environmentOnly", true);
      return next();
    });
    internal.route("/", resources);
    internal.all("*", c => c.json({ error: "not_found" }, 404));
  }
  return { api, internal, finishExternalLogin, finishAdminSaml };
}

async function readBody(c: HttpContext) {
  return await readJsonObject(c) ?? {};
}

function createEnvironmentApi({ service }: Resources) {
  const session = (c: HttpContext) => c.get("environmentActor") ?? c.get("adminSession");
  const routes = new Hono<HttpEnv>();
  const selected = (c: HttpContext) => c.get("environmentTarget")?.service ?? service;
  routes.get("/access-policy/:id", async c => c.json(await selected(c).accessPolicy(c.req.param("id"))));
  routes.put("/access-policy/:id", async c => {
    await selected(c).saveAccessPolicy(session(c), c.req.param("id"), await readBody(c));
    return c.json({ ok: true });
  });
  routes.get("/directory/:id", async c => c.json(await selected(c).directory(session(c), c.req.param("id"), "list")));
  routes.post("/directory/:id/:action", async c => c.json(await selected(c).directory(session(c), c.req.param("id"), c.req.param("action"), await readBody(c))));
  routes.get("/overview", async c => c.json(await selected(c).overview()));
  routes.get("/accounts", async c => {
    const { page, q, status, organizationId, sort, direction } = c.req.query();
    const { member } = session(c);
    const { sessions, hasMoreSessions, accounts, hasMore } = await selected(c).accounts(Number(page ?? 1), q, status, {
      sessionPage: c.req.query("sessionPage") === undefined ? undefined : Number(c.req.query("sessionPage")),
      showDevice: "role" in member && member.role === "admin",
      membershipStatus: c.req.query("membershipStatus"), organization: organizationId, sort, direction, dashboard: true, role: c.req.query("role"),
      subject: c.req.query("subject"), provider: c.req.query("provider"), excludeOrganization: c.req.query("excludeOrganization"),
    });
    return c.json({ accounts: accounts.map(withAvatar), hasMore, sessions, hasMoreSessions });
  });
  routes.get("/account-emails", async c => c.json(
    await selected(c).userMail(c.req.query("subject") ?? "", Number(c.req.query("page") ?? 1))));
  routes.get("/invitations", async c => c.json(
    await selected(c).userInvitations(Number(c.req.query("page") ?? 1), c.req.query())));
  routes.post("/invitations", async c => c.json(await selected(c).createUserInvitation(session(c), await readBody(c)), 201));
  routes.post("/invitations/:id/resend", async c => c.json(await selected(c).resendUserInvitation(session(c), c.req.param("id"))));
  routes.post("/invitations/:id/revoke", async c => {
    await selected(c).revokeUserInvitation(session(c), c.req.param("id"));
    return c.json({ ok: true });
  });
  routes.get("/audit", async c => {
    if (c.get("environmentOnly") && c.req.query("scope") !== undefined) return c.json({ error: "not_found" }, 404);
    return c.json(await selected(c).auditEvents(c.req.query("before"), c.req.query("scope"), c.req.query()));
  });
  routes.get("/enterprise", async c => {
    const status = await selected(c).enterpriseStatus();
    return c.json({ saml: { enabled: status.saml > 0 }, scim: { enabled: status.scim > 0 } });
  });

  routes.get("/organizations", async c => c.json(
    await selected(c).customerOrganizations(Number(c.req.query("page") ?? 1), c.req.query("q"), c.req.query("users"), c.req.query(), 20)));
  routes.post("/organizations", async c => c.json(
    await selected(c).saveCustomerOrganization(session(c), await readBody(c)), 201));
  routes.patch("/organizations/:id", async c => c.json(
    await selected(c).saveCustomerOrganization(session(c), await readBody(c), c.req.param("id"))));
  routes.patch("/organizations/:id/metadata", async c => {
    await selected(c).updateOrganizationMetadata(session(c), c.req.param("id"), await readBody(c));
    return c.json({ ok: true });
  });
  routes.post("/organizations/:id/delete", async c => {
    await selected(c).deleteEmptyOrganization(session(c), c.req.param("id"), (await readBody(c)).name);
    return c.json({ ok: true });
  });
  routes.put("/organizations/:id/sign-in-policy", async c => {
    await selected(c).saveOrganizationPolicy(session(c), c.req.param("id"), await readBody(c));
    return c.json({ ok: true });
  });
  routes.post("/organizations/:id/roles", async c => {
    await selected(c).saveRole(session(c), c.req.param("id"), await readBody(c));
    return c.json({ ok: true }, 201);
  });
  routes.patch("/organizations/:id/roles/:slug", async c => {
    await selected(c).saveRole(session(c), c.req.param("id"), await readBody(c), c.req.param("slug"));
    return c.json({ ok: true });
  });
  routes.delete("/organizations/:id/roles/:slug", async c => {
    await selected(c).removeRole(session(c), c.req.param("id"), c.req.param("slug"));
    return c.json({ ok: true });
  });
  routes.post("/organizations/:id/membership", async c => {
    await selected(c).setOrganizationMembership(session(c), c.req.param("id"), await readBody(c));
    return c.json({ ok: true });
  });

  routes.get("/clients", async c => c.json(await selected(c).listClients(true)));
  routes.post("/clients", async c => c.json(await selected(c).createClient(session(c), await readBody(c)), 201));
  routes.patch("/clients/:id", async c => {
    await selected(c).updateClient(session(c), c.req.param("id"), await readBody(c));
    return c.json({ ok: true });
  });
  routes.post("/clients/:id/delete", async c => {
    await selected(c).deleteDraft(session(c), c.req.param("id"), (await readBody(c)).name);
    return c.json({ ok: true });
  });
  routes.get("/clients/credential-previews", async c => c.json(await selected(c).clientCredentialPreviews()));
  routes.post("/clients/:id/credentials", async c =>
    c.json(await selected(c).clientCredentials(session(c), c.req.param("id"))));
  routes.post("/clients/:id/secret", async c => {
    const secret = await selected(c).rotateSecret(session(c), c.req.param("id"), (await readBody(c))?.overlap === true);
    return c.json({ secret });
  });

  routes.get("/keys", async c => c.json(await selected(c).listScopedKeys(c.req.query())));
  routes.post("/keys", async c => c.json(await selected(c).createScopedKey(session(c), await readBody(c)), 201));
  routes.delete("/keys/:id", async c => {
    await selected(c).revokeScopedKey(session(c), c.req.param("id"));
    return c.json({ ok: true });
  });

  routes.get("/api-keys", async c => c.json(await selected(c).listApiKeys()));
  routes.delete("/api-keys/:id", async c => {
    await selected(c).revokeApiKey(session(c), c.req.param("id"));
    return c.json({ ok: true });
  });

  routes.get("/methods", async c => {
    const methods = await selected(c).listMethods();
    return c.json(c.get("environmentOnly") ? methods.filter(method => !dashboardLoginMethods.includes(method.id)) : methods);
  });
  routes.get("/methods/:id/secret-preview", async c => {
    const id = c.req.param("id");
    if (c.get("environmentOnly") && dashboardLoginMethods.includes(id)) return c.json({ error: "not_found" }, 404);
    return c.json({ preview: await selected(c).methodSecretPreview(id) });
  });
  routes.put("/methods/:id", async c => {
    const id = c.req.param("id");
    if (c.get("environmentOnly") && dashboardLoginMethods.includes(id)) return c.json({ error: "not_found" }, 404);
    await selected(c).saveMethod(session(c), id, await readBody(c));
    return c.json({ ok: true });
  });
  routes.get("/email-providers", async c => c.json(await selected(c).emailProviders()));
  routes.put("/email-providers/active", async c => {
    await selected(c).selectEmailProvider(session(c), await readBody(c));
    return c.json({ ok: true });
  });
  routes.post("/email-providers/test", async c => {
    const input = await readJsonObject(c);
    if (!input || (input.id !== undefined && typeof input.id !== "string")) {
      return c.json({ error: "invalid_email_provider" }, 400);
    }
    await selected(c).testEmailProvider(session(c), input?.id);
    return c.json({ ok: true });
  });
  routes.put("/email-providers/:id", async c => {
    await selected(c).saveEmailProvider(session(c), c.req.param("id"), await readBody(c));
    return c.json({ ok: true });
  });
  routes.get("/graph-mail", async c => c.json(await selected(c).graphMailSettings()));
  routes.put("/graph-mail", async c => {
    await selected(c).saveGraphMail(session(c), await readBody(c));
    return c.json({ ok: true });
  });
  routes.post("/graph-mail/check", async c => {
    await selected(c).checkGraphMail();
    return c.json({ ok: true });
  });
  routes.get("/smtp", async c => c.json(await selected(c).smtpSettings()));
  routes.put("/smtp", async c => {
    await selected(c).saveSmtp(session(c), await readBody(c));
    return c.json({ ok: true });
  });
  routes.post("/smtp/check", async c => {
    await selected(c).checkSmtp();
    return c.json({ ok: true });
  });

  routes.post("/accounts", async c => {
    return c.json(await selected(c).createAccount(session(c), await readBody(c)), 201);
  });
  routes.patch("/accounts/:subject", async c => {
    await selected(c).updateAccount(session(c), c.req.param("subject"), await readBody(c));
    return c.json({ ok: true });
  });
  routes.post("/accounts/:subject/disable", async c => {
    await selected(c).disableAccount(session(c), c.req.param("subject"));
    return c.json({ ok: true });
  });
  routes.post("/accounts/:subject/enable", async c => {
    await selected(c).enableAccount(session(c), c.req.param("subject"));
    return c.json({ ok: true });
  });
  routes.post("/accounts/:subject/revoke-sessions", async c => {
    await selected(c).revokeSessions(session(c), c.req.param("subject"));
    return c.json({ ok: true });
  });
  return routes;
}

export function createEnvironmentDataApi(service: AdminService, verifyAccessToken: (token: string) => Promise<boolean>) {
  const api = new Hono<HttpEnv>();
  api.onError((error, c) => {
    if (error instanceof AdminError && error.message === "unauthorized") c.header("WWW-Authenticate", "Bearer");
    return adminError(error, c);
  });
  const scopeFor = new Map([
    ["users", "users:read"], ["clients", "applications:read"], ["organizations", "organizations:read"],
  ]);
  api.post("/api-keys/validate", bodyLimit({ maxSize: 1024 }), async c => {
    c.header("Cache-Control", "no-store");
    const auth = /^Bearer (aqapp_[\w-]{43})$/i.exec(c.req.header("Authorization") ?? "");
    if (!auth) throw new AdminError("unauthorized");
    const client = await service.authenticateApplicationKey(auth[1], "keys:validate");
    return c.json(await service.validateOwnerKey(client, await readBody(c)));
  });
  api.use("*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    const bearer = /^Bearer ([A-Za-z0-9_-]{1,256})$/i.exec(c.req.header("Authorization") ?? "")?.[1];
    if (!bearer) throw new AdminError("unauthorized");
    if (bearer.startsWith("aqapp_")) {
      const scope = scopeFor.get(c.req.path.split("/").at(-1) ?? "");
      if (!scope || c.req.method !== "GET") throw new AdminError("unauthorized");
      await service.authenticateApplicationKey(bearer, scope);
    } else if (bearer.startsWith("aqk_")) await service.authenticateApiKey(bearer);
    else if (!await verifyAccessToken(bearer)) throw new AdminError("unauthorized");
    return next();
  });
  api.get("/users", async c => {
    const { page, q, status, organizationId, sort, direction } = c.req.query();
    return c.json(await service.accounts(Number(page ?? 1), q, status, { organization: organizationId, sort, direction }));
  });
  api.get("/organizations", async c => {
    const { page, q } = c.req.query();
    const { organizations, hasMore } = await service.customerOrganizations(Number(page ?? 1), q);
    return c.json({
      organizations: organizations.map(({ id, name, domains, externalId, memberCount, createdAt }) =>
        ({ id, name, domains, externalId, memberCount, createdAt })),
      hasMore,
    });
  });
  api.get("/clients", async c => c.json(await service.listClients()));
  return api;
}
