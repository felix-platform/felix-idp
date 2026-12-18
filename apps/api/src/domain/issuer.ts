export const rootEnvironment = "default";
export const environmentPrefix = "/user_management/";
const clientIdPattern = /^client_[a-f0-9]{32}$/;

export function issuerPath(issuer: URL) {
  return issuer.pathname === "/" ? "" : issuer.pathname;
}

export function issuerId(issuer: URL) {
  return issuer.origin + issuerPath(issuer);
}

export function issuerCookieSuffix(issuer: URL) {
  return issuerPath(issuer) && "-" + issuer.pathname.split("/").at(-1);
}

export function environmentIssuer(origin: string, clientId: string) {
  if (!clientIdPattern.test(clientId)) throw new Error("Invalid environment client ID");
  return origin + environmentPrefix + clientId;
}

export function clientIdFromIssuer(origin: string, value: unknown) {
  const prefix = origin + environmentPrefix;
  const id = typeof value === "string" && value.startsWith(prefix) && value.slice(prefix.length);
  return id && clientIdPattern.test(id) ? id : null;
}
