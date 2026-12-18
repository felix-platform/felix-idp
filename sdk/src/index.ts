import { FelixApiError, directoryQuery, type Application, type Membership, type Organization, type PageOptions, type User, type UserFilters, type ValidatedApiKey } from "./directory.js";
export { FelixApiError, type Application, type Membership, type Organization, type PageOptions, type User, type UserFilters, type ValidatedApiKey } from "./directory.js";
import { createHash } from "node:crypto";
import {
  allowInsecureRequests,
  authorizationCodeGrant,
  buildAuthorizationUrl,
  ClientSecretBasic,
  clientCredentialsGrant,
  Configuration,
  enableNonRepudiationChecks,
  randomNonce,
  randomPKCECodeVerifier,
  randomState,
  tokenIntrospection,
} from "openid-client";

const sessionScope = "aiquis.session";
const flowValue = /^[A-Za-z0-9_-]{43}$/;
const authorizationState = /^[A-Za-z0-9_.-]{43,4096}$/;

export interface FelixIdpOptions {
  issuer: string | URL;
  clientId: string;
  clientSecret: string;
  redirectUri: string | URL;
}

export interface AuthorizationFlow {
  state: string;
  nonce: string;
  verifier: string;
}

export interface AcceptedInvitation {
  id: string;
  /** The verified recipient, which can differ from the address originally invited. */
  email: string;
  organization: { id: string; name: string; role: "member" | "admin" } | null;
}

function acceptedInvitation(value: unknown): AcceptedInvitation | undefined {
  if (value === undefined) return;
  const malformed = () => new Error("Felix IdP returned an invalid invitation");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw malformed();
  const { id, email, organization } = value as Record<string, unknown>;
  if (typeof id !== "string" || !id || typeof email !== "string" || email.length > 254
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw malformed();
  if (organization === null) return { id, email, organization };
  if (!organization || typeof organization !== "object" || Array.isArray(organization)) throw malformed();
  const { id: orgId, name, role } = organization as Record<string, unknown>;
  if (typeof orgId !== "string" || !orgId || typeof name !== "string" || !name.trim()
    || (role !== "member" && role !== "admin")) throw malformed();
  return { id, email, organization: { id: orgId, name, role } };
}

export interface Authentication {
  invitation?: AcceptedInvitation;
  subject: string;
  idToken: string;
  accessToken: string;
  expiresIn: number;
}

export type AccessTokenStatus =
  | { active: false }
  | { active: true; subject: string; scopes: string[] };

function localHttp(url: URL): boolean {
  return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
}

function readUrl(value: string | URL, name: string): URL {
  const url = new URL(value);
  if (url.username || url.password || url.href.includes("#") || (url.protocol !== "https:" && !localHttp(url))) {
    throw new TypeError(`${name} must use HTTPS or local HTTP, without credentials or a fragment`);
  }
  return url;
}

abstract class DirectoryClient {
  protected readonly issuer: string;
  protected abstract directoryToken(): Promise<string>;

  constructor(input: string | URL) {
    const issuer = readUrl(input, "issuer");
    const managed = /^\/user_management\/client_[a-f0-9]{32}$/.test(issuer.pathname);
    if ((issuer.pathname !== "/" && !managed) || issuer.href.includes("?")) {
      throw new TypeError("issuer must be an origin or end in /user_management/<environment client ID>");
    }
    this.issuer = managed ? issuer.href : issuer.origin;
  }

  protected async request<T>(path: string, body?: { value: string }): Promise<T> {
    const accessToken = await this.directoryToken();
    const response = await fetch(this.issuer + "/api/v1/" + path, {
      method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { Authorization: "Bearer " + accessToken, ...(body && { "Content-Type": "application/json" }) },
      body: body && JSON.stringify(body),
    });
    if (!response.ok) throw new FelixApiError(response.status, response.headers.get("retry-after"));
    return response.json() as Promise<T>;
  }

  listUsers(options: UserFilters = {}) {
    return this.request<{ accounts: User[]; hasMore: boolean }>("users?" + directoryQuery(options));
  }

  listOrganizations(options: PageOptions = {}) {
    return this.request<{ organizations: Organization[]; hasMore: boolean }>("organizations?" + directoryQuery(options));
  }

  async *iterateUsers(options: UserFilters = {}): AsyncGenerator<User> {
    for (let page = options.page ?? 1; ; page++) {
      const { accounts, hasMore } = await this.listUsers({ ...options, page });
      yield* accounts;
      if (!hasMore) return;
    }
  }

  async *iterateOrganizations(options: PageOptions = {}): AsyncGenerator<Organization> {
    for (let page = options.page ?? 1; ; page++) {
      const { organizations, hasMore } = await this.listOrganizations({ ...options, page });
      yield* organizations;
      if (!hasMore) return;
    }
  }

  listApplications() {
    return this.request<Application[]>("clients");
  }
}

/** Server-side access with an application API key, independent of OIDC login. */
export class FelixApi extends DirectoryClient {
  readonly #apiKey: string;

  constructor({ issuer, apiKey }: { issuer: string | URL; apiKey: string }) {
    super(issuer);
    if (!/^aqapp_[\w-]{43}$/.test(apiKey)) throw new TypeError("Expected an application API key");
    this.#apiKey = apiKey;
  }

  protected async directoryToken() { return this.#apiKey; }

  validateApiKey(value: string) {
    if (!/^aq(?:usr|org)_[\w-]{43}$/.test(value)) throw new TypeError("Expected a user or organization API key");
    return this.request<ValidatedApiKey>("api-keys/validate", { value });
  }
}

export class FelixIdp extends DirectoryClient {
  private readonly configuration: Configuration;
  private readonly redirectUri: URL;
  private readonly clientId: string;

  protected async directoryToken() { return (await this.getAccessToken()).accessToken; }

  constructor({ issuer: input, clientId, clientSecret, redirectUri }: FelixIdpOptions) {
    super(input);
    const issuer = new URL(this.issuer);
    const callback = readUrl(redirectUri, "redirectUri");
    if (callback.href.includes("?") || (localHttp(callback) && !localHttp(issuer))) {
      throw new TypeError("redirectUri must not have a query or use HTTP with an HTTPS issuer");
    }
    if (!clientId || clientSecret.length < 32) {
      throw new TypeError("Provide a client ID and a client secret of at least 32 characters");
    }
    this.clientId = clientId;
    this.redirectUri = callback;
    this.configuration = new Configuration({
      issuer: this.issuer,
      authorization_endpoint: this.issuer + "/auth",
      token_endpoint: this.issuer + "/token",
      jwks_uri: this.issuer + "/jwks",
      introspection_endpoint: this.issuer + "/token/introspection",
      id_token_signing_alg_values_supported: ["RS256"],
    }, clientId, { id_token_signed_response_alg: "RS256" }, ClientSecretBasic(clientSecret));
    this.configuration.timeout = 5;
    if (localHttp(issuer)) allowInsecureRequests(this.configuration);
    enableNonRepudiationChecks(this.configuration);
  }

  getAuthorizationUrl({ forceLogin = false, requestInvitation = false } = {}): { url: URL; flow: AuthorizationFlow } {
    const flow = { state: randomState(), nonce: randomNonce(), verifier: randomPKCECodeVerifier() };
    const url = buildAuthorizationUrl(this.configuration, {
      redirect_uri: this.redirectUri.href,
      scope: `openid ${sessionScope}${requestInvitation ? " aiquis.invitation" : ""}`,
      state: flow.state,
      nonce: flow.nonce,
      code_challenge: createHash("sha256").update(flow.verifier).digest("base64url"),
      code_challenge_method: "S256",
      ...(forceLogin && { prompt: "login" }),
    });
    return { url, flow };
  }

  async authenticateWithCode(callback: string | URL | URLSearchParams, flow: AuthorizationFlow): Promise<Authentication> {
    if (!flow || typeof flow.state !== "string" || !authorizationState.test(flow.state)
        || ![flow.nonce, flow.verifier].every(value => typeof value === "string" && flowValue.test(value))) {
      throw new TypeError("Provide the stored authorization flow for this browser");
    }
    const url = new URL(callback instanceof URLSearchParams ? this.redirectUri : callback);
    if (callback instanceof URLSearchParams) url.search = callback.toString();
    if (url.origin !== this.redirectUri.origin || url.pathname !== this.redirectUri.pathname
        || url.username || url.password || url.href.includes("#")) {
      throw new Error("Authorization callback does not match redirectUri");
    }

    const tokens = await authorizationCodeGrant(this.configuration, url, {
      expectedState: flow.state,
      expectedNonce: flow.nonce,
      pkceCodeVerifier: flow.verifier,
    }).catch(() => { throw new Error("Could not verify the Felix IdP authorization response"); });
    const claims = tokens.claims();
    const subject = claims?.sub;
    if (!subject || !tokens.id_token || !tokens.expires_in || tokens.expires_in <= 0) {
      throw new Error("Felix IdP returned an incomplete authentication result");
    }
    const invitation = acceptedInvitation(claims.aiquis_invitation);
    return { subject, idToken: tokens.id_token, accessToken: tokens.access_token, expiresIn: tokens.expires_in,
      ...(invitation && { invitation }) };
  }

  async getAccessToken() {
    const result = await clientCredentialsGrant(this.configuration, { scope: "environment.read" });
    return { accessToken: result.access_token, expiresIn: result.expires_in };
  }

  async introspectAccessToken(accessToken: string): Promise<AccessTokenStatus> {
    const result = await tokenIntrospection(this.configuration, accessToken, { token_type_hint: "access_token" })
      .catch(() => { throw new Error("Could not check the Felix IdP access token"); });
    if (!result.active || result.client_id !== this.clientId || !result.sub) return { active: false };
    return { active: true, subject: result.sub, scopes: result.scope?.split(/\s+/).filter(Boolean) ?? [] };
  }

  async logoutEverywhere(accessToken: string): Promise<void> {
    if (!/^[A-Za-z0-9._~-]{16,512}$/.test(accessToken)) throw new TypeError("Invalid access token");
    const response = await fetch(this.issuer + "/api/v1/logout", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(5000),
      headers: { Authorization: "Bearer " + accessToken },
    });
    if (response.status !== 204) throw new Error("Could not revoke Felix IdP sessions");
  }

  async isSessionActive(accessToken: string, subject: string): Promise<boolean> {
    const result = await this.introspectAccessToken(accessToken);
    return result.active && result.subject === subject
      && (result.scopes.includes(sessionScope) || result.scopes.includes("erpboost.session"));
  }
}
