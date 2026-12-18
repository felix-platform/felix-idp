import type { HttpBindings } from "@hono/node-server";
import type { Context } from "hono";
import type { Provider } from "oidc-provider";
import { isRecord } from "../../domain/input.ts";
import type { AdminService, DashboardSession, Session } from "../../application/admin.ts";
import type { Address } from "../../domain/ip-allowlist.ts";
import type { IssuerRequest } from "./issuer-router.ts";

export type HttpEnv = {
  Bindings: HttpBindings & { incoming: IssuerRequest };
  Variables: {
    clientIp: Address | null;
    adminSession: DashboardSession;
    environmentActor?: Session;
    environmentOnly?: boolean;
    environmentTarget?: { issuer: URL; service: AdminService };
  };
};
export type HttpContext = Context<HttpEnv>;
export type Interaction = Awaited<ReturnType<Provider["interactionDetails"]>>;

export async function readJsonObject(c: HttpContext) {
  const value = await c.req.json<unknown>().catch(() => null);
  return isRecord(value) ? value : null;
}
