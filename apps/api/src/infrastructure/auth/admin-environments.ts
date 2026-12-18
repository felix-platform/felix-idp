import { isRecord } from "../../domain/input.ts";
import type { HonoRequest } from "hono";
import { createHash, timingSafeEqual } from "node:crypto";

type EnvironmentTarget = { issuer: string; name: string; kind: "production" | "nonproduction"; token: string };

const digest = (value: string) => createHash("sha256").update(value).digest();
const environmentHeader = "x-aiquis-environment";
const actorHeader = "x-aiquis-admin-actor";
export const internalAdminPath = "/admin/internal";

export function selectedEnvironment(request: HonoRequest) {
  return request.header(environmentHeader) || undefined;
}

export function readAdminEnvironments(env: NodeJS.ProcessEnv, issuer: URL) {
  function origin(value: string) {
    const url = new URL(value);
    const local = issuer.protocol === "http:" && url.protocol === "http:"
      && ["localhost", "127.0.0.1"].includes(url.hostname);
    if ((!local && url.protocol !== "https:") || url.href !== url.origin + "/" || url.origin === issuer.origin) {
      throw new Error("Invalid administrative environment URL");
    }
    return url.origin;
  }
  if (env.IDP_MANAGED_PROJECTS === "true") {
    if (env.IDP_ADMIN_ENVIRONMENTS || env.IDP_ADMIN_CONSOLE_URL || env.IDP_ADMIN_CONSOLE_TOKEN ||
        env.IDP_ADMIN_DEFAULT_ENVIRONMENT || env.IDP_ADMIN_INCLUDE_LOCAL_ENVIRONMENT ||
        env.IDP_PROJECT_ONLY === "true" || env.IDP_ADMIN_PROJECTS) {
      throw new Error("Managed projects require a standalone issuer");
    }
    return { managedProjects: true };
  }
  if (env.IDP_PROJECT_ONLY === "true") {
    if (env.IDP_ADMIN_ENVIRONMENTS || env.IDP_ADMIN_CONSOLE_URL || env.IDP_ADMIN_CONSOLE_TOKEN || env.IDP_ADMIN_DEFAULT_ENVIRONMENT) {
      throw new Error("Project-only mode requires a standalone issuer");
    }
    // Only explicitly configured projects are navigable. Never reuse historical environment rows.
    const projects: unknown = JSON.parse(env.IDP_ADMIN_PROJECTS || "[]");
    if (!Array.isArray(projects)) throw new Error("IDP_ADMIN_PROJECTS must be an array");
    const seen = new Set<string>();
    const linkedProjects = projects.map((entry: unknown) => {
      if (!isRecord(entry)) throw new Error("Invalid project");
      const name = typeof entry?.name === "string" ? entry.name.trim() : "";
      if (!name || name.length > 100 || typeof entry.issuer !== "string") throw new Error("Invalid project");
      const url = origin(entry.issuer);
      if (seen.has(url) || (entry.issuer !== url && entry.issuer !== url + "/")) throw new Error("Invalid or duplicate project URL");
      seen.add(url);
      return { name, issuer: url };
    });
    return { projectOnly: true, linkedProjects };
  }
  const tokenPattern = /^[A-Za-z0-9_-]{43,128}$/;
  function token(value: unknown) {
    if (typeof value !== "string" || !tokenPattern.test(value)) throw new Error("Invalid administrative environment token");
    return value;
  }

  if (env.IDP_ADMIN_CONSOLE_URL || env.IDP_ADMIN_CONSOLE_TOKEN) {
    if (!env.IDP_ADMIN_CONSOLE_URL || env.IDP_ADMIN_ENVIRONMENTS || env.IDP_ADMIN_DEFAULT_ENVIRONMENT || env.IDP_ADMIN_INCLUDE_LOCAL_ENVIRONMENT) {
      throw new Error("Configure one administrative environment mode");
    }
    return { consoleUrl: origin(env.IDP_ADMIN_CONSOLE_URL), inboundToken: token(env.IDP_ADMIN_CONSOLE_TOKEN) };
  }
  if (!env.IDP_ADMIN_ENVIRONMENTS) {
    if (env.IDP_ADMIN_DEFAULT_ENVIRONMENT) throw new Error("Configure IDP_ADMIN_ENVIRONMENTS for the default environment");
    if (env.IDP_ADMIN_INCLUDE_LOCAL_ENVIRONMENT) throw new Error("Configure IDP_ADMIN_ENVIRONMENTS before including the local environment");
    return {};
  }
  let entries: unknown;
  try {
    entries = JSON.parse(env.IDP_ADMIN_ENVIRONMENTS);
  } catch {
    throw new Error("Invalid IDP_ADMIN_ENVIRONMENTS JSON");
  }
  if (!Array.isArray(entries) || !entries.length) throw new Error("IDP_ADMIN_ENVIRONMENTS must list environments");
  const environments = new Map<string, EnvironmentTarget>();
  const tokens = new Set<string>();
  for (const entry of entries) {
    if (!isRecord(entry)) throw new Error("Invalid administrative environment");
    const name = typeof entry?.name === "string" ? entry.name.trim() : "";
    if (!name || name.length > 100 || (entry.kind !== "production" && entry.kind !== "nonproduction") || typeof entry.issuer !== "string") {
      throw new Error("Invalid administrative environment");
    }
    const url = origin(entry.issuer);
    const secret = token(entry.token);
    if (environments.has(url) || tokens.has(secret)) throw new Error("Duplicate administrative environment or token");
    environments.set(url, { issuer: url, name, kind: entry.kind, token: secret });
    tokens.add(secret);
  }
  const defaultIssuer = env.IDP_ADMIN_DEFAULT_ENVIRONMENT ? origin(env.IDP_ADMIN_DEFAULT_ENVIRONMENT) : issuer.origin;
  if (defaultIssuer !== issuer.origin && !environments.has(defaultIssuer)) throw new Error("Default administrative environment is not configured");
  const includeLocal = env.IDP_ADMIN_INCLUDE_LOCAL_ENVIRONMENT;
  if (includeLocal && includeLocal !== "true") throw new Error("IDP_ADMIN_INCLUDE_LOCAL_ENVIRONMENT must be true when set");
  return { environments, defaultIssuer, includeLocal: defaultIssuer === issuer.origin || includeLocal === "true" };
}

export function authenticateEnvironmentRequest(request: HonoRequest, token: string) {
  if (!timingSafeEqual(digest(request.header("Authorization") ?? ""), digest(`Bearer ${token}`))) return null;
  const actor = request.header(actorHeader);
  if (!actor || actor.length > 1024 || !/^[A-Za-z0-9_-]+$/.test(actor)) return null;
  return Buffer.from(actor, "base64url").toString("utf8");
}

export async function callEnvironment(target: EnvironmentTarget, request: HonoRequest, path: string, actor: { email: string }) {
  const destination = new URL(target.issuer);
  destination.pathname = internalAdminPath + path;
  destination.search = new URL(request.url).search;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${target.token}`,
    [actorHeader]: Buffer.from(actor.email, "utf8").toString("base64url"),
  };
  const body = request.method === "GET" ? undefined : await request.text();
  if (body !== undefined) headers["Content-Type"] = "application/json";
  try {
    const response = await fetch(destination, {
      method: request.method, headers, body, redirect: "error", signal: AbortSignal.timeout(8000),
    });
    // Only exchange JSON. Cookies, redirect locations, and other upstream headers stay on the server.
    if (response.status === 401) return { status: 502, content: { error: "environment_unavailable" } };
    const content: unknown = await response.json();
    return { status: response.status, content };
  } catch {
    return { status: 502, content: { error: "environment_unavailable" } };
  }
}
