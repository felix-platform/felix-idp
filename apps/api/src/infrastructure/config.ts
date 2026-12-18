import type { ExternalCredentials } from "./auth/discover.ts";
import { parseIssuerKeys, type IssuerKeys } from "./auth/environment-keys.ts";
import { readFile } from "node:fs/promises";
import { readAdminEnvironments } from "./auth/admin-environments.ts";
import { readSamlConfig } from "./auth/saml.ts";
import { microsoftTenantPattern, normalizeEmail } from "../domain/identity.ts";

function httpUrl(value: string) {
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1"].includes(url.hostname);
  if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) ||
      url.username || url.password || url.hash || url.search) {
    throw new Error("Use HTTPS, or HTTP on localhost for development");
  }
  return url;
}

function initialAdmin({ ADMIN_USERNAME, ADMIN_PASSWORD }: NodeJS.ProcessEnv) {
  if (!ADMIN_USERNAME && !ADMIN_PASSWORD) return undefined;
  const email = normalizeEmail(ADMIN_USERNAME);
  // Keep accepting existing bootstrap credentials when upgrading an initialized instance.
  if (!email || typeof ADMIN_PASSWORD !== "string" || ADMIN_PASSWORD.length < 12 || ADMIN_PASSWORD.length > 256) {
    throw new Error("Set ADMIN_USERNAME to an email address and ADMIN_PASSWORD to a password of 12 to 256 characters");
  }
  return { email, password: ADMIN_PASSWORD };
}

export function readConfig(env: NodeJS.ProcessEnv) {
  const issuer = httpUrl(env.IDP_ISSUER ?? "http://localhost:9000");
  if (issuer.pathname !== "/") throw new Error("IDP_ISSUER must be a URL origin");
  const local = issuer.protocol === "http:";
  const clientSecret = env.IDP_CLIENT_SECRET ?? "";
  const redirectUri = env.IDP_CLIENT_REDIRECT_URI ? httpUrl(env.IDP_CLIENT_REDIRECT_URI) : undefined;
  if ((clientSecret || redirectUri) && (clientSecret.length < 32 || !redirectUri)) {
    throw new Error("Configure both the initial client callback and a client secret of at least 32 characters");
  }
  if (!local && redirectUri && redirectUri.protocol !== "https:") throw new Error("IDP_CLIENT_REDIRECT_URI must use HTTPS");
  const port = Number(env.PORT ?? (local ? issuer.port || "80" : "9000"));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
  if (local && issuer.port !== String(port)) throw new Error("For HTTP, IDP_ISSUER must specify the listening port");
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const scimToken = env.IDP_SCIM_TOKEN || "";
  if (scimToken && !/^[A-Za-z0-9_-]{32,256}$/.test(scimToken)) throw new Error("Invalid IDP_SCIM_TOKEN");
  return {
    issuer,
    scimToken,
    azureIngress: env.IDP_AZURE_INGRESS === "true" || Boolean(env.CONTAINER_APP_NAME && env.CONTAINER_APP_REVISION),
    admin: initialAdmin(env),
    adminEnvironments: readAdminEnvironments(env, issuer),
    saml: readSamlConfig(env, issuer),
    client: redirectUri && { id: env.IDP_CLIENT_ID || "aiquis-idp", secret: clientSecret, redirectUri: redirectUri.href },
    consoleEnvironment: {
      organizationName: env.IDP_ORGANIZATION_NAME || "Felix",
      projectName: env.IDP_PROJECT_NAME || "Felix IdP",
      name: env.IDP_ENVIRONMENT_NAME || (local ? "Local" : "Self-hosted"),
    },
    keysFile: env.IDP_KEYS_FILE || "secrets/keys.json",
    port,
    host: local ? "127.0.0.1" : "0.0.0.0",
  };
}

export async function loadKeys(path: string): Promise<IssuerKeys> {
  return parseIssuerKeys(JSON.parse(await readFile(path, "utf8")));
}

export function environmentMethods(env: NodeJS.ProcessEnv) {
  const methods: Record<string, ExternalCredentials> = {};
  if (env.GOOGLE_CLIENT_ID || env.GOOGLE_CLIENT_SECRET) {
    methods.google = { clientId: env.GOOGLE_CLIENT_ID ?? "", clientSecret: env.GOOGLE_CLIENT_SECRET ?? "" };
  }
  if (env.MICROSOFT_TENANT_ID || env.MICROSOFT_CLIENT_ID || env.MICROSOFT_CLIENT_SECRET) {
    const tenantId = env.MICROSOFT_TENANT_ID?.toLowerCase();
    if (!microsoftTenantPattern.test(tenantId ?? "")) throw new Error("MICROSOFT_TENANT_ID must be an Entra tenant UUID");
    methods.microsoft = { tenantId, clientId: env.MICROSOFT_CLIENT_ID ?? "", clientSecret: env.MICROSOFT_CLIENT_SECRET ?? "" };
  }
  if (Object.values(methods).some(({ clientId, clientSecret }) => !clientId || !clientSecret)) {
    throw new Error("Initial login methods require both a client ID and a client secret");
  }
  return methods;
}
