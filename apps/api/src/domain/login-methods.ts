export const dashboardPasswordMethod = "dashboard-password";
export const externalMethods = ["microsoft", "google"] as const;
export type ExternalProvider = typeof externalMethods[number];
export const loginMethods = ["email", "password", ...externalMethods];
export const dashboardExternalMethods = { microsoft: "dashboard-microsoft", google: "dashboard-google" };
export const dashboardSamlMethod = "dashboard-saml";
export const dashboardLoginMethods = [dashboardPasswordMethod, dashboardSamlMethod, ...Object.values(dashboardExternalMethods)];

export function externalProvider(id: unknown) {
  return externalMethods.find(name => name === id || dashboardExternalMethods[name] === id);
}

export function parseClientUrls(value: unknown, issuer: URL, kind: "redirect" | "origin" = "redirect") {
  if (!Array.isArray(value) || !value.length || value.length > 10) return null;
  const urls = [];
  for (const input of value) {
    if (typeof input !== "string" || !input.trim() || input.length > 320 || /\s/.test(input.trim())) return null;
    try {
      const url = new URL(input.trim());
      const local = issuer.protocol === "http:" && url.protocol === "http:"
        && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
      if ((!local && url.protocol !== "https:") || url.username || url.password || url.href.includes("#")) return null;
      // Browsers can serialize a wildcard hostname as %2A while Node keeps the literal *.
      if (/\*|%2a/i.test(url.hostname)) return null;
      if (kind === "origin" && url.href !== url.origin + "/") return null;
      urls.push(kind === "origin" ? url.origin : url.href);
    } catch { return null; }
  }
  return [...new Set(urls)];
}

export const signInSessionSeconds = 3600;
