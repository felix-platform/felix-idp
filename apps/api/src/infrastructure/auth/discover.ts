import * as oidc from "openid-client";

export type ExternalCredentials = { clientId: string; clientSecret: string; tenantId?: string | null };

export function discoverUpstream(name: string, { clientId, clientSecret, tenantId }: ExternalCredentials) {
  const issuer = name === "google"
    ? "https://accounts.google.com"
    : `https://login.microsoftonline.com/${tenantId}/v2.0`;
  return oidc.discovery(new URL(issuer), clientId, undefined, oidc.ClientSecretPost(clientSecret), {
    execute: [oidc.enableNonRepudiationChecks],
  });
}
