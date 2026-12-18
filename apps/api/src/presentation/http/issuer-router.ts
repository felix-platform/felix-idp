import { dashboardPaths } from "../../domain/dashboard-paths.ts";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Bindings } from "../../runtime.ts";
import type { createManagedProjects } from "../../application/managed-projects.ts";
import { createServer } from "node:http";
import { clientIdFromIssuer, environmentPrefix, issuerId } from "../../domain/issuer.ts";

export type IssuerRequest = IncomingMessage & { originalUrl?: string; baseUrl?: string };
export type Handler = (request: IssuerRequest, response: ServerResponse, path: string) => unknown;
type ResolvedEnvironment = { service: Bindings["adminService"]; issuer: URL; handle: Handler };
export type ServerConfig = Bindings & {
  projects?: ReturnType<typeof createManagedProjects>;
  loadEnvironment?: (clientId: string) => Promise<Bindings | null>;
};
export type HandlerConfig = ServerConfig & {
  resolveEnvironment?: (value: string) => Promise<ResolvedEnvironment | null>;
};

// The dashboard and registered upstream callbacks stay at the origin.
// Every managed OIDC provider, including the default one, uses a client ID.
export function issuerRouter(root: ServerConfig, createHandler: (config: HandlerConfig) => Handler) {
  const { issuer, loadEnvironment } = root;
  const cache = new Map<string, Promise<ResolvedEnvironment | null>>();
  async function resolveEnvironment(value: string): Promise<ResolvedEnvironment | null> {
    const id = clientIdFromIssuer(issuer.origin, value);
    if (!loadEnvironment || !id) return null;
    if (value === issuerId(issuer)) return { service: root.adminService, issuer, handle: handleRoot };
    const cached = cache.get(id);
    if (cached) {
      cache.delete(id);
      cache.set(id, cached);
      return cached;
    }
    const loading = loadEnvironment(id).then(bindings => bindings && ({
      service: bindings.adminService, issuer: bindings.issuer, handle: createHandler(bindings),
    }));
    if (cache.size >= 24) {
      const oldest = cache.keys().next();
      if (!oldest.done) cache.delete(oldest.value);
    }
    cache.set(id, loading);
    try {
      const result = await loading;
      if (!result && cache.get(id) === loading) cache.delete(id);
      return result;
    } catch (error) {
      if (cache.get(id) === loading) cache.delete(id);
      throw error;
    }
  }

  const handleRoot = createHandler({ ...root, resolveEnvironment });
  return createServer(async (request: IssuerRequest, response) => {
    let url;
    try {
      if (!request.url) throw new Error();
      url = new URL(request.url, issuer);
      if (request.headers.host !== issuer.host || url.origin !== issuer.origin ||
          !request.url.startsWith("/") || request.url.split("?")[0] !== url.pathname) throw new Error();
    } catch {
      return response.writeHead(400).end();
    }
    delete request.headers["x-forwarded-host"];
    delete request.headers["x-forwarded-port"];
    request.headers["x-forwarded-proto"] = issuer.protocol.slice(0, -1);
    if (!url.pathname.startsWith(environmentPrefix)) return handleRoot(request, response, url.pathname);
    const end = url.pathname.indexOf("/", environmentPrefix.length);
    if (end < 0) return response.writeHead(404).end();
    const mount = url.pathname.slice(0, end);
    const path = url.pathname.slice(end);
    if (dashboardPaths.includes(path) || path.startsWith("//") || path.startsWith("/admin") || (path.startsWith("/scim/") && !path.startsWith("/scim/v2/directories/"))) {
      return response.writeHead(404).end();
    }
    try {
      const target = await resolveEnvironment(issuer.origin + mount);
      if (!target) return response.writeHead(404).end();
      request.originalUrl = request.url;
      request.baseUrl = mount;
      request.url = request.url.slice(mount.length);
      return await target.handle(request, response, path);
    } catch (error) {
      console.error("Environment request failed", error instanceof Error ? error.name : "Unknown error");
      if (!response.headersSent) response.writeHead(503);
      response.end();
    }
  });
}
