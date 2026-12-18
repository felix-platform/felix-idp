import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import type { Provider } from "oidc-provider";
import type { InvitationSession } from "../../application/invitation-sign-in.ts";
import { invitationHash } from "../../application/invitations.ts";
import { sessionRequest } from "../../application/session-request.ts";
import { issuerPath } from "../../domain/issuer.ts";
import type { HandlerConfig } from "./issuer-router.ts";
import { readJsonObject, type HttpEnv, type HttpContext } from "./context.ts";
import { adminError } from "./admin.ts";

export const invitationPath = "/invitation";

export function createInvitationApi(service: HandlerConfig["invitationSignIn"], issuer: URL, provider: Provider) {
  const api = new Hono<HttpEnv>();
  const mount = issuerPath(issuer);
  const secure = issuer.protocol === "https:";
  const options = { path: mount + invitationPath, secure, httpOnly: true, sameSite: "Strict", maxAge: 300 } as const;
  api.onError(adminError);
  api.use("*", bodyLimit({ maxSize: 16384 }), async (c, next) => {
    if (c.req.header("Origin") !== issuer.origin) return c.json({ error: "forbidden" }, 403);
    return sessionRequest.run({
      ipAddress: c.get("clientIp")?.toString() ?? null,
      userAgent: c.req.header("User-Agent")?.slice(0, 512) || null,
    }, next);
  });

  // An invitation starts outside an OAuth request. Create a fresh provider
  // session, never an authorization code or a grant on behalf of the client.
  const saveSession: InvitationSession = async ({ accountId, method, mfa, ttl }) => {
    const session = new provider.Session();
    session.loginAccount({ accountId, amr: mfa ? [method, "mfa"] : [method] });
    return { sessionId: await session.save(ttl), uid: session.uid };
  };

  async function submit(c: HttpContext, action?: "begin" | "finish") {
    const input = await readJsonObject(c) ?? {};
    const cookie = (secure ? "__Secure-" : "") + "aiquis-invite-" + invitationHash(typeof input.token === "string" ? input.token : "").slice(0, 24);
    const context = { address: c.get("clientIp"), binding: getCookie(c, cookie), saveSession };
    const result = action ? await service.factor(action, input, context) : await service.accept(input, context);
    if (result.step === "options") return c.json(result.options);
    if (result.step !== "complete") {
      const { binding, ...challenge } = result;
      setCookie(c, cookie, binding, options);
      return c.json(challenge);
    }

    const { sessionId, ttl, ...completed } = result;
    // Sign with the provider's own keys and publish only after commit. Move
    // both Set-Cookie values into Hono so its Node adapter preserves them.
    const { incoming, outgoing } = c.env;
    const ctx = provider.createContext(incoming, outgoing);
    ctx.cookies.set(provider.cookieName("session"), sessionId, {
      path: mount || "/", secure, httpOnly: true, signed: true, sameSite: "lax", maxAge: ttl * 1000,
    });
    const headers = outgoing.getHeader("set-cookie");
    outgoing.removeHeader("set-cookie");
    for (const value of Array.isArray(headers) ? headers : [headers]) {
      if (typeof value === "string") c.header("Set-Cookie", value, { append: true });
    }
    if (context.binding) deleteCookie(c, cookie, { path: options.path, secure });
    return c.json(completed);
  }

  api.post("/preview", async c => c.json(await service.preview(await readJsonObject(c) ?? {})));
  api.post("/accept", c => submit(c));
  api.post("/factor/begin", c => submit(c, "begin"));
  api.post("/factor/finish", c => submit(c, "finish"));
  return api;
}
