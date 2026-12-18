import type { Hono } from "hono";
import type { Bindings } from "../../runtime.ts";
import type { HttpEnv, HttpContext, Interaction } from "./context.ts";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { issuerCookieSuffix, issuerPath } from "../../domain/issuer.ts";
import { samlLifetimeMs } from "../../application/saml-login.ts";

const relayPattern = /^[a-zA-Z0-9_-]{43}$/;

export function registerSaml(app: Hono<HttpEnv>, { samlLogin, issuer, getInteraction, finishLogin, finishAdmin, allowed }: {
  allowed(c: HttpContext, scope: "admin" | "app"): Promise<boolean>;
  finishAdmin?: (c: HttpContext, relay: string, response: string) => Promise<Response>;
  samlLogin: NonNullable<Bindings["samlLogin"]>; issuer: URL;
  getInteraction(c: HttpContext): Promise<Interaction>;
  finishLogin(c: HttpContext, interaction: Interaction, accountId: string): Promise<Response>;
}) {
  const secure = issuer.protocol === "https:";
  const cookie = (secure ? "__Host-aiquis-idp-saml" : "aiquis-idp-saml") + issuerCookieSuffix(issuer);
  const options = { path: "/", secure, httpOnly: true, sameSite: secure ? "None" : "Lax", maxAge: samlLifetimeMs / 1000 } as const;
  const loginUrl = issuerPath(issuer) + "/sign-in";
  const error = (c: HttpContext) => c.redirect(loginUrl + "?error=provider", 303);

  app.get("/sign-in/saml/metadata", async c => {
    const xml = await samlLogin.metadata();
    return xml ? c.body(xml, 200, { "Content-Type": "application/samlmetadata+xml; charset=utf-8" }) : c.notFound();
  });

  app.post("/sign-in/saml", bodyLimit({ maxSize: 4096 }), async c => {
    if (c.req.header("Origin") !== issuer.origin) return c.text("Forbidden", 403);
    const interaction = await getInteraction(c);
    if (interaction.prompt.name !== "login") return error(c);
    const form = await c.req.parseBody();
    const result = await samlLogin.begin(interaction.uid, form.email);
    if (!result) return c.redirect(loginUrl + "?error=sso", 303);
    const { relay, location } = result;
    setCookie(c, cookie, relay, options);
    return c.redirect(location, 303);
  });

  app.post("/sign-in/saml/callback", bodyLimit({ maxSize: 256000 }), async c => {
    const form = await c.req.parseBody().catch(() => null);
    const relay = form?.RelayState;
    const response = form?.SAMLResponse;
    if (typeof relay !== "string" || typeof response !== "string" || !/^[A-Za-z0-9+/=\r\n]+$/.test(response)) return error(c);
    const dashboard = /^admin\.[a-zA-Z0-9_-]{43}$/.test(relay);
    if (!await allowed(c, dashboard ? "admin" : "app")) return c.text("Forbidden", 403);
    if (dashboard) return finishAdmin ? finishAdmin(c, relay, response) : error(c);
    if (!relayPattern.test(relay) || getCookie(c, cookie) !== relay) return error(c);
    if (!await samlLogin.verify(relay, response)) return error(c);
    return c.redirect(loginUrl + "/saml/finish", 303);
  });

  app.get("/sign-in/saml/finish", async c => {
    const relay = getCookie(c, cookie);
    if (!relay || !relayPattern.test(relay)) return error(c);
    const interaction = await getInteraction(c);
    if (interaction.prompt.name !== "login") return error(c);
    const accountId = await samlLogin.finish(relay, interaction.uid);
    if (!accountId) return error(c);
    deleteCookie(c, cookie, { ...options, maxAge: 0 });
    return finishLogin(c, interaction, accountId);
  });
}
