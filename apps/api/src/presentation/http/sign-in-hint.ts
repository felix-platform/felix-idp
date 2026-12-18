import type { Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import { loginMethods } from "../../domain/login-methods.ts";

// This cookie only identifies the button to highlight on this browser.
export function signInHint(path: string, secure: boolean) {
  const name = secure ? "__Secure-aiquis-idp-last-used" : "aiquis-idp-last-used";
  return {
    read(c: Context) {
      const method = getCookie(c, name);
      return method && loginMethods.includes(method) || method === "saml" ? { lastUsed: method } : {};
    },
    remember(c: Context, method: string) {
      setCookie(c, name, method, { path, secure, httpOnly: true, sameSite: "Lax", maxAge: 60 * 60 * 24 * 90 });
    },
  };
}
