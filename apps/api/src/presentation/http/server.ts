import { dashboardPaths } from "../../domain/dashboard-paths.ts";
import { normalizeEmail } from "../../domain/identity.ts";
import { gatewayFor, gatewayScope } from "../../infrastructure/auth/gateway.ts";
import { directoryApi } from "./directory.ts";
import type { Next } from "hono";
import type { SessionPolicy } from "../../application/client-settings.ts";
import type { Client, InteractionResults } from "oidc-provider";
import type { HandlerConfig, ServerConfig, Handler } from "./issuer-router.ts";
import { readJsonObject, type HttpContext, type HttpEnv, type Interaction } from "./context.ts";
import { permits } from "../../domain/ip-allowlist.ts";
import { sessionRequest } from "../../application/session-request.ts";
import { clientIp } from "./client-ip.ts";
import { timingSafeEqual, createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { issuerCookieSuffix, issuerId, issuerPath } from "../../domain/issuer.ts";
import { issuerRouter } from "./issuer-router.ts";
import { resolve } from "node:path";
import { getRequestListener } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { Provider, errors, interactionPolicy } from "oidc-provider";
import { interactionTtl } from "../../application/sign-in.ts";
import { externalMethods, signInSessionSeconds } from "../../domain/login-methods.ts";
import { internalAdminPath } from "../../infrastructure/auth/admin-environments.ts";
import { createAdminApi, createEnvironmentDataApi, environmentDataPath } from "./admin.ts";
import { createInvitationApi, invitationPath } from "./invitation.ts";
import { registerSaml } from "./saml.ts";
import { signInHint } from "./sign-in-hint.ts";

const signInPath = "/sign-in";
const adminApiPath = "/admin/api";
const sessionScope = "felix.session";
const invitationScope = "felix.invitation";
const applicationScopes = ["email", sessionScope, invitationScope];
const hasSessionScope = (token: { scopes: ReadonlySet<string> }) => token.scopes.has(sessionScope);
// Only the adapter can supply this metadata. Dynamic client registration is off.
function clientPolicy(client?: Client): SessionPolicy {
  return (client as (Client & { felix_policy?: SessionPolicy }) | undefined)?.felix_policy
    ?? { maxSessionSeconds: signInSessionSeconds, idleTimeoutSeconds: null, accessTokenSeconds: null, allowedOrigins: [] };
}

const environmentReadScope = "environment.read";
const environmentTokenTtl = 300;
const adminStatePrefix = "admin.";
const adminInteractionId = (binding: string) => "admin:" + createHash("sha256").update(binding).digest("base64url");

export function createIdpServer(config: ServerConfig) {
  return issuerRouter(config, createHandler);
}

function createHandler({
  originOrg, projects, resolveEnvironment, invitationSignIn,
  issuer, keys, azureIngress, assets = "./apps/web/dist",
  logoutEverywhere, appSecurity, loginLinks, previousSecret, security, adapter, signIn, externalLogin, dashboardExternalLogin, samlLogin, checkHealth, adminService, adminEnvironments, sync,
}: HandlerConfig): Handler {
  const mount = issuerPath(issuer);
  const loginUrl = mount + signInPath;
  const suffix = issuerCookieSuffix(issuer);
  const gateway = gatewayFor(issuerId(issuer));
  const environmentAudience = issuerId(issuer) + environmentDataPath;
  const prompts = interactionPolicy.base();
  const loginPrompt = prompts.get("login");
  if (!loginPrompt) throw new Error("Missing OIDC login prompt");
  loginPrompt.checks.add(new interactionPolicy.Check(
    "additional_authentication", "Additional authentication required", "login_required",
    ctx => ctx.state.requireMfa === true || ctx.state.applicationExpired === true,
  ));
  const provider = new Provider(issuerId(issuer), {
    adapter,
    extraClientMetadata: { properties: ["felix_policy"], validator: () => {} },
    clientBasedCORS: (_context, origin, client) => clientPolicy(client).allowedOrigins.includes(origin),
    scopes: ["openid", ...applicationScopes, environmentReadScope, ...(gateway.clients.size ? [gatewayScope] : [])],
    // Include requested claims in the signed ID token of the code flow.
    conformIdTokenClaims: false,
    claims: { openid: ["sub"], email: ["email", "email_verified"], [invitationScope]: ["felix_invitation"] },
    subjectTypes: ["public"],
    features: {
      devInteractions: { enabled: false },
      clientCredentials: { enabled: true },
      resourceIndicators: {
        defaultResource: (context, _client, oneOf) =>
          context.oidc.params?.grant_type !== "client_credentials" ? oneOf
            : context.oidc.params.scope === gatewayScope ? gateway.resource : environmentAudience,
        async getResourceServerInfo(context, resource, client) {
          const params = context.oidc.params;
          if (params?.grant_type !== "client_credentials") throw new errors.InvalidTarget();
          if (resource === gateway.resource && gateway.audience && gateway.clients.has(client.clientId)) {
            if (params.scope !== gatewayScope) throw new errors.InvalidScope("request the ai.invoke scope", gatewayScope);
            return { scope: gatewayScope, audience: gateway.audience, accessTokenFormat: "jwt",
              jwt: { sign: { alg: "RS256" } } };
          }
          if (resource !== environmentAudience || !await adminService.environmentReadAllowed(client.clientId)) {
            throw new errors.InvalidTarget();
          }
          const scope = typeof params.scope === "string" ? params.scope : "";
          if (scope.trim() !== environmentReadScope) {
            throw new errors.InvalidScope("request the environment.read scope", scope);
          }
          return { scope: environmentReadScope, accessTokenFormat: "opaque" };
        },
      },
      introspection: {
        enabled: true,
        allowedPolicy: async (_context, client, token) => token.clientId === client.clientId
          && (!("accountId" in token) || !token.accountId || (await appSecurity.canAccess(token.accountId, client.clientId)
            && !!token.sessionUid && await appSecurity.active({ clientId: client.clientId, uid: token.sessionUid,
              issuedAt: token.iat, policy: clientPolicy(client) }))),
      },
    },
    cookies: {
      keys: keys.cookieKeys,
      ...(mount && { names: {
        session: "_session" + suffix, interaction: "_interaction" + suffix, resume: "_interaction_resume" + suffix,
      } }),
      long: { path: mount || "/", signed: true, sameSite: "lax", httpOnly: true },
      short: { signed: true, sameSite: "lax", httpOnly: true },
    },
    jwks: keys.jwks,
    ttl: {
      ClientCredentials: environmentTokenTtl, IdToken: 300, AuthorizationCode: 60, Interaction: interactionTtl,
      AccessToken: (context, token, client) => {
        const policy = clientPolicy(client);
        const age = Math.max(0, Math.floor(Date.now() / 1000) - (context.oidc.entities.AuthorizationCode?.authTime ?? Date.now() / 1000));
        const ttl = policy.accessTokenSeconds ?? (hasSessionScope(token) ? signInSessionSeconds : 300);
        return Math.max(1, Math.floor(Math.min(ttl, policy.maxSessionSeconds - age)));
      },
      Session: (context, session) => {
        const now = Math.floor(Date.now() / 1000);
        const expiry = (session.loginTs ?? now) + clientPolicy(context.oidc.client).maxSessionSeconds;
        return Math.max(1, Math.max(session.exp ?? 0, expiry) - now);
      },
      Grant: signInSessionSeconds,
    },
    pkce: { required: () => true },
    interactions: { policy: prompts, url: () => loginUrl },
    async findAccount(context, accountId, token) {
      const clientId = token?.clientId ?? context.oidc.client?.clientId ?? context.oidc.params?.client_id;
      if (clientId && (typeof clientId !== "string" || !await appSecurity.canAccess(accountId, clientId))) {
        throw new errors.AccessDenied("application access policy");
      }
      if (token && typeof clientId === "string" && "sessionUid" in token) {
        const client = context.oidc.client ?? await provider.Client.find(clientId);
        if (!client || !token.sessionUid || !await appSecurity.active({ clientId, uid: token.sessionUid,
          issuedAt: token.iat, policy: clientPolicy(client) })) return undefined;
      }
      if (!token && /^\/auth(?:\/|$)/i.test(context.path)) {
        const session = context.oidc.session;
        if (session?.uid && typeof clientId === "string") {
          context.state.applicationExpired = !await appSecurity.active({ clientId, uid: session.uid,
            loginTs: session.loginTs, policy: clientPolicy(context.oidc.client) });
        }
        const policy = await appSecurity.policy(accountId, clientIp(context.req, azureIngress));
        if (!policy.allowed) throw new errors.AccessDenied("organization network policy");
        context.state.requireMfa = policy.required && !context.oidc.session?.amr?.includes("mfa");
      }
      const account = await signIn.findAccount(accountId);
      if (!account) return undefined;
      return {
        accountId,
        async claims(use, scope) {
          const scopes = scope.split(" ");
          const email = scopes.includes("email") && normalizeEmail(account.email);
          const claims = { sub: accountId, ...(email && { email, email_verified: account.emailVerified }) };
          if (use === "id_token" && scopes.includes(invitationScope) && typeof clientId === "string"
            && token && "sessionUid" in token && token.sessionUid) {
            const invitation = await invitationSignIn.claim(accountId, clientId, token.sessionUid);
            if (invitation) return { ...claims, felix_invitation: invitation };
          }
          return claims;
        },
      };
    },
    renderError(context) {
      context.type = "text/plain";
      context.body = "認証リクエストを完了できませんでした。";
    },
  });

  // Client is scoped to this provider instance.
  const compare = provider.Client.prototype.compareClientSecret;
  provider.Client.prototype.compareClientSecret = async function (actual) {
    if (await compare.call(this, actual)) return true;
    const previous = await previousSecret(this.clientId);
    const digest = (value: string) => createHash("sha256").update(value).digest();
    return !!previous && timingSafeEqual(digest(previous), digest(actual));
  };
  provider.proxy = issuer.protocol === "https:";
  const denied = "このIPアドレスからはアクセスできません。";
  // Also guard silent authorization and resume requests that skip the login UI.
  provider.use(async (ctx, next) => {
    // Resolve a missing return URL before the provider validates both the client
    // and its allow-list. Do not replace explicitly supplied (even invalid) values.
    if (ctx.method === "GET" && ctx.path === "/session/end" && typeof ctx.query.client_id === "string"
      && !Object.hasOwn(ctx.query, "post_logout_redirect_uri")) {
      const links = await loginLinks(ctx.query.client_id);
      if (links?.defaultSignOut) ctx.querystring += "&post_logout_redirect_uri=" + encodeURIComponent(links.defaultSignOut);
    }
    if (/^\/auth(?:\/|$)/i.test(ctx.path) &&
        !permits(await adminService.networks("app"), clientIp(ctx.req, azureIngress))) {
      ctx.set("Cache-Control", "no-store");
      ctx.status = 403;
      ctx.body = denied;
      return;
    }
    return sessionRequest.run({
      ipAddress: clientIp(ctx.req, azureIngress)?.toString() ?? null,
      userAgent: ctx.req.headers["user-agent"]?.slice(0, 512) || null,
    }, next);
  });
  const handleProtocol = provider.callback();
  const app = new Hono<HttpEnv>();
  const index = readFileSync(resolve(assets, "index.html"), "utf8");
  const adminIndex = index.replace("<html ", '<html class="dark" ');
  const secure = issuer.protocol === "https:";
  const adminFlowCookie = (name: string) => `${secure ? "__Host-" : ""}felix-idp-admin-${name}`;
  const adminFlowCookieOptions = { path: "/", secure, httpOnly: true, sameSite: "Lax" } as const;
  const appHint = signInHint(loginUrl, secure);
  const getInteraction = (c: HttpContext) => provider.interactionDetails(c.env.incoming, c.env.outgoing);

  async function finish(c: HttpContext, result: InteractionResults, asJson = false, method?: string) {
    const location = await provider.interactionResult(c.env.incoming, c.env.outgoing, result);
    if (method) appHint.remember(c, method);
    return asJson ? c.json({ redirect: location }) : c.redirect(location, 303);
  }

  const factorCookie = (secure ? "__Secure-felix-factor" : "felix-factor") + suffix;
  const factorOptions = { path: loginUrl, secure, httpOnly: true, sameSite: "Strict", maxAge: 300 } as const;
  type LoginOptions = { authVersion?: number; method?: string; asJson?: boolean; verified?: boolean; codes?: string[] };
  async function finishLogin(c: HttpContext, interaction: Interaction, accountId: string,
    { authVersion, method = accountId.split(":")[0], asJson = false, verified = false, codes }: LoginOptions = {}) {
    if (typeof interaction.params.client_id !== "string" || !await appSecurity.canAccess(accountId, interaction.params.client_id)) {
      return finish(c, { error: "access_denied" }, asJson);
    }
    const policy = await appSecurity.policy(accountId, c.get("clientIp"));
    if (!policy.allowed) return asJson ? c.json({ error: "ip_denied" }, 403) : c.text("組織のIP制限によりログインできません。", 403);
    if (policy.required && !verified) {
      const binding = await appSecurity.start(interaction.uid, accountId, authVersion, method);
      setCookie(c, factorCookie, binding, factorOptions);
      return asJson ? c.json({ redirect: loginUrl }) : c.redirect(loginUrl, 303);
    }
    const result = await signIn.completeLogin(interaction.uid, interaction.params.client_id, accountId, authVersion);
    if (result !== "ok") {
      if (asJson) return c.json({ error: "invalid_code" }, 401);
      return c.redirect(result === "expired" ? loginUrl : `${loginUrl}?error=credentials`, 303);
    }
    const login = { accountId, amr: verified ? [method, "mfa"] : [method] };
    if (codes) {
      const redirect = await provider.interactionResult(c.env.incoming, c.env.outgoing, { login });
      appHint.remember(c, method);
      return c.json({ redirect, codes });
    }
    return finish(c, { login }, asJson, method);
  }

  app.onError((error, c) => {
    if (error instanceof errors.SessionNotFound) return c.redirect(loginUrl, 303);
    const code = error.name === "PrismaClientKnownRequestError" && "code" in error ? error.code : undefined;
    console.error("IdP request failed", error.name, ...(code ? [code] : []));
    return c.text("ログインを完了できませんでした。元のアプリからやり直してください。", 500);
  });

  app.get("/health", async (c) => {
    await checkHealth();
    return c.json({ status: "ok" });
  });
  app.get("/assets/*", serveStatic({ root: assets }));
  const externalCallbackPath = (name: string) => `${signInPath}/${name}/callback`;
  app.use("*", async (c, next) => {
    const url = new URL(c.req.url);
    const path = c.req.path;
    const adminCallback = externalMethods.some(name => path === externalCallbackPath(name))
      && url.searchParams.get("state")?.startsWith(adminStatePrefix);
    const dashboard = dashboardPaths.includes(path) || path.startsWith(adminApiPath + "/") || path === adminApiPath || adminCallback;
    const interactive = [signInPath, invitationPath].some(root => path === root || path.startsWith(root + "/"));
    if ((!dashboard && !interactive) || path === "/sign-in/saml/metadata") return next();
    const address = clientIp(c.env.incoming, azureIngress);
    c.set("clientIp", address);
    // The shared ACS selects its IP policy after reading the bounded RelayState.
    if (samlLogin && path === "/sign-in/saml/callback" && c.req.method === "POST") return next();
    if (permits(await adminService.networks(dashboard ? "admin" : "app"), address)) return next();
    c.header("Cache-Control", "no-store");
    return path.startsWith(adminApiPath) ? c.json({ error: "ip_denied" }, 403) : c.text(denied, 403);
  });
  app.use(signInPath, addBrowserHeaders);
  app.use(`${signInPath}/*`, addBrowserHeaders);
  for (const page of dashboardPaths) app.get(page, addBrowserHeaders, (c) => {
    const url = new URL(c.req.url);
    if (url.searchParams.has("section")) return c.notFound();
    if (adminEnvironments?.consoleUrl) {
      const console = new URL(adminEnvironments.consoleUrl);
      console.pathname = url.pathname;
      console.search = url.search;
      console.searchParams.set("environment", issuer.origin);
      return c.redirect(console.href, 302);
    }
    c.header("Referrer-Policy", "same-origin");
    return c.html(adminIndex);
  });
  app.get(invitationPath, addBrowserHeaders, c => c.html(index));
  app.use(`${invitationPath}/*`, addBrowserHeaders);
  app.route(invitationPath, createInvitationApi(invitationSignIn, issuer, provider));
  app.use(`${adminApiPath}/*`, addBrowserHeaders);
  const admin = mount && !projects ? null : createAdminApi({ projects, resolveEnvironment, security, service: adminService, issuer, adminEnvironments, samlLogin, async beginExternalLogin(c, name) {
    const binding = randomBytes(32).toString("base64url");
    const location = await dashboardExternalLogin.start(name, adminInteractionId(binding), adminStatePrefix);
    if (!location) return c.redirect(`/?error=${name}`, 303);
    setCookie(c, adminFlowCookie(name), binding, { ...adminFlowCookieOptions, maxAge: interactionTtl });
    return c.redirect(location, 303);
  } });
  if (admin) {
    app.route(adminApiPath, admin.api);
    app.route(internalAdminPath, admin.internal);
  }
  app.post(environmentDataPath + "/logout", async c => {
    c.header("Cache-Control", "no-store");
    const bearer = /^Bearer ([A-Za-z0-9._~-]{16,512})$/i.exec(c.req.header("authorization") ?? "");
    const token = bearer && await provider.AccessToken.find(bearer[1]);
    if (!token?.accountId || !hasSessionScope(token) || token.isSenderConstrained()) {
      return c.body(null, 401);
    }
    await logoutEverywhere(token.accountId);
    return c.body(null, 204);
  });
  app.route(environmentDataPath, createEnvironmentDataApi(adminService, async (value) => {
    const token = await provider.ClientCredentials.find(value);
    return token?.aud === environmentAudience && token.scopes.has(environmentReadScope)
      && !token.isSenderConstrained() && !!token.clientId && await adminService.environmentReadAllowed(token.clientId);
  }));
  app.route("/scim/v2/directories", directoryApi(sync));
  if (originOrg) app.route("/scim/v2", directoryApi(sync, originOrg));

  function addBrowserHeaders(c: HttpContext, next: Next) {
    c.header("Cache-Control", "no-store");
    c.header("Referrer-Policy", "no-referrer");
    browserPolicy(c);
    c.header("X-Content-Type-Options", "nosniff");
    return next();
  }

  function browserPolicy(c: HttpContext, clientOrigin = "") {
    c.header("Content-Security-Policy",
      `default-src 'self'; font-src 'self' data:; img-src 'self' data:; ` +
      `base-uri 'none'; frame-ancestors 'none'; form-action 'self' ${clientOrigin} https://accounts.google.com https://login.microsoftonline.com`);
  }

  app.get(signInPath + "/start", async c => {
    const params = new URL(c.req.url).searchParams;
    if (params.getAll("client_id").length !== 1) return c.notFound();
    const links = await loginLinks(params.get("client_id"));
    // A hosted start can expand the default. /auth itself still requires the
    // exact registered redirect_uri and validates the full authorization request.
    if (links && params.get("response_type") === "code") {
      if (!params.has("redirect_uri")) params.set("redirect_uri", links.defaultRedirect);
      return c.redirect(mount + "/auth?" + params, 303);
    }
    return links?.initiateLoginUrl ? c.redirect(links.initiateLoginUrl, 303) : c.notFound();
  });

  app.get(signInPath, async (c) => {
    const interaction = await getInteraction(c).catch((error) => {
      if (!(error instanceof errors.SessionNotFound)) throw error;
    });
    if (interaction?.prompt.name === "consent" && interaction.session?.accountId) {
      if (typeof interaction.params.client_id !== "string" || !await appSecurity.canAccess(interaction.session.accountId, interaction.params.client_id)) {
        return finish(c, { error: "access_denied" });
      }
      if (!await signIn.findAccount(interaction.session.accountId)) {
        return finish(c, { error: "access_denied" });
      }
      // Only grant application scopes requested by this registered client.
      const grant = (interaction.grantId ? await provider.Grant.find(interaction.grantId) : undefined)
        ?? new provider.Grant({ clientId: interaction.params.client_id, accountId: interaction.session.accountId });
      if (!grant.exp) {
        const client = await provider.Client.find(interaction.params.client_id);
        if (!client) return finish(c, { error: "access_denied" });
        grant.exp = Math.floor(Date.now() / 1000) + clientPolicy(client).maxSessionSeconds;
      }
      const scopes = typeof interaction.params.scope === "string" ? interaction.params.scope.split(" ") : [];
      grant.addOIDCScope(["openid", ...applicationScopes.filter(scope => scopes.includes(scope))].join(" "));
      return finish(c, { consent: { grantId: await grant.save() } });
    }
    if (typeof interaction?.params.redirect_uri === "string") browserPolicy(c, new URL(interaction.params.redirect_uri).origin);
    // A same-origin form submission must include its Origin for the CSRF check.
    c.header("Referrer-Policy", "same-origin");
    return c.html(index);
  });

  app.get(`${signInPath}/interaction`, async (c) => {
    try {
      const interaction = await getInteraction(c);
      const binding = getCookie(c, factorCookie);
      if (binding && interaction.prompt.name === "login") {
        const factor = await appSecurity.step(interaction.uid, binding, "status", null, c.get("clientIp"));
        if (!("error" in factor)) return c.json({ active: true, factor });
      }
      const [methods, links] = await Promise.all([signIn.methods(), loginLinks(interaction.params.client_id)]);
      return c.json({ active: interaction.prompt.name === "login", ...methods, signUpUrl: links?.signUpUrl, ...appHint.read(c) });
    } catch (error) {
      if (!(error instanceof errors.SessionNotFound)) throw error;
      return c.json({ active: false, email: false, password: false, reset: false, microsoft: false, google: false });
    }
  });

  if (samlLogin) registerSaml(app, {
    samlLogin, issuer, getInteraction, finishLogin, finishAdmin: admin?.finishAdminSaml,
    allowed: async (c, scope) => permits(await adminService.networks(scope), c.get("clientIp")),
  });
  const standardLimit = bodyLimit({ maxSize: 4096 });
  const factorLimit = bodyLimit({ maxSize: 32768 });
  app.post(`${signInPath}/*`, (c, next) => c.req.path === "/sign-in/factor/finish"
    ? factorLimit(c, next) : standardLimit(c, next), async (c, next) => {
    if (c.req.header("Origin") !== issuer.origin) return c.text("Forbidden", 403);
    return next();
  });

  async function emailInteraction(c: HttpContext) {
    try {
      const interaction = await getInteraction(c);
      return interaction.prompt.name === "login" && interaction;
    } catch (error) {
      if (!(error instanceof errors.SessionNotFound)) throw error;
      return null;
    }
  }

  for (const action of ["begin", "finish"]) {
    app.post(`${signInPath}/factor/${action}`, async c => {
      const interaction = await emailInteraction(c);
      if (!interaction) return c.json({ error: "interaction_expired" }, 400);
      const result = await appSecurity.step(interaction.uid, getCookie(c, factorCookie), action,
        await readJsonObject(c), c.get("clientIp"));
      if ("error" in result) return c.json(result, 400);
      if (action === "begin" || !("accountId" in result) || !result.accountId) return c.json(result);
      deleteCookie(c, factorCookie, { path: loginUrl, secure });
      return finishLogin(c, interaction, result.accountId, { ...result, asJson: true, verified: true });
    });
  }
  app.post(`${signInPath}/password`, async (c) => {
    if (!await signIn.passwordAvailable()) return c.json({ error: "method_unavailable" }, 503);
    const interaction = await emailInteraction(c);
    if (!interaction) return c.json({ error: "interaction_expired" }, 400);
    const input = await readJsonObject(c) ?? {};
    const { account, busy } = await signIn.checkPassword(input?.email, input?.password);
    if (busy) return c.json({ error: "busy" }, 429);
    if (!account) return c.json({ error: "invalid_credentials" }, 401);
    return finishLogin(c, interaction, `password:${account.id}`, { authVersion: account.authVersion, method: "password", asJson: true });
  });

  async function appEmailRequest(c: HttpContext, verify: boolean) {
    const input = await readJsonObject(c) ?? {};
    if (!await signIn.emailAvailable(input?.reset === true)) return c.json({ error: "email_unavailable" }, 503);
    const interaction = await emailInteraction(c);
    if (!interaction) return c.json({ error: "interaction_expired" }, 400);
    const result = verify
      ? await signIn.verifyEmailCode(interaction.uid, input)
      : await signIn.requestEmailCode(interaction.uid, input);
    if (result.error) return c.json(result, result.error === "invalid_code" ? 401 : 400);
    if (verify && input.reset === true && "ok" in result && result.ok) {
      const links = await loginLinks(interaction.params.client_id);
      return c.json({ ok: true, redirect: links?.passwordResetUrl ?? null });
    }
    if ("account" in result && result.account) return finishLogin(c, interaction, `password:${result.account.id}`,
      { authVersion: result.account.authVersion, method: "email", asJson: true });
    return c.json(result);
  }

  app.post(`${signInPath}/email/start`, (c) => appEmailRequest(c, false));
  app.post(`${signInPath}/email/verify`, (c) => appEmailRequest(c, true));

  for (const name of externalMethods) {
    app.post(`${signInPath}/${name}`, async (c) => {
      const interaction = await getInteraction(c);
      if (interaction.prompt.name !== "login") return c.redirect(loginUrl, 303);
      const location = await externalLogin.start(name, interaction.uid);
      return c.redirect(location ?? `${loginUrl}?error=provider`, 303);
    });

    app.get(externalCallbackPath(name), async (c) => {
      const request = c.env.incoming;
      if (!request.url) return c.notFound();
      const callback = new URL(projects ? request.url : request.originalUrl ?? request.url, issuer);
      const [state] = callback.searchParams.getAll("state");
      const validState = state && callback.searchParams.getAll("state").length === 1 && state.length <= 128;
      if (state?.startsWith(adminStatePrefix)) {
        if (!admin || request.baseUrl) return c.notFound();
        const cookie = adminFlowCookie(name);
        const binding = getCookie(c, cookie);
        if (!validState || !binding || !/^[\w-]{43}$/.test(binding)) return c.redirect(`/?error=${name}`, 303);
        const claims = await dashboardExternalLogin.claims(name, adminInteractionId(binding), callback, state);
        if (claims) deleteCookie(c, cookie, adminFlowCookieOptions);
        return admin.finishExternalLogin(c, name, claims);
      }

      // Read the scoped interaction cookie after returning to the registered
      // origin. Code redemption still requires the original redirect URI.
      if (projects && !request.baseUrl) {
        if (!validState) return c.redirect(loginUrl + "?error=provider", 303);
        return c.redirect(mount + callback.pathname + callback.search, 303);
      }
      const interaction = await getInteraction(c);
      if (interaction.prompt.name !== "login") return c.redirect(loginUrl, 303);
      if (!validState) return c.redirect(`${loginUrl}?error=provider`, 303);
      const claims = await externalLogin.claims(name, interaction.uid, callback, state);
      if (!claims) return c.redirect(`${loginUrl}?error=provider`, 303);
      const accountId = await signIn.registerExternalAccount(name, claims);
      return finishLogin(c, interaction, accountId);
    });
  }

  const handleApp = getRequestListener(app.fetch);
  return (request, response, path) => {
    if (projects && !request.baseUrl) {
      if (path === invitationPath && request.method === "GET") {
        return response.writeHead(302, { Location: mount + request.url, "Cache-Control": "no-store" }).end();
      }
      const shared = dashboardPaths.includes(path) || path === "/health" || path.startsWith("/assets/") || path.startsWith("/admin/")
        || path.startsWith("/scim/v2/") || path === "/sign-in/saml/metadata" || path === "/sign-in/saml/callback"
        || externalMethods.some(name => path === externalCallbackPath(name));
      if (!shared) return response.writeHead(404).end();
      return handleApp(request, response);
    }
    const appPath = dashboardPaths.includes(path) || ["/health", signInPath, adminApiPath, invitationPath].includes(path)
      || path.startsWith(`${invitationPath}/`) || path.startsWith(`${signInPath}/`) || path.startsWith(`${adminApiPath}/`) || path.startsWith(`${internalAdminPath}/`)
      || path.startsWith(`${environmentDataPath}/`) || path.startsWith("/assets/") || path.startsWith("/scim/v2/");
    return appPath ? handleApp(request, response) : handleProtocol(request, response);
  };
}
