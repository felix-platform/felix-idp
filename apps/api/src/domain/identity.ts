import { createHash } from "node:crypto";

export type SamlIdentity = { id: string; provider: "saml"; email: string | null; name: string | null; legacyId?: string };
export type AccountVersion = { id: string; authVersion: number };

export function externalSubject(provider: string, { iss, sub }: { iss: string; sub: string }, namespace?: string) {
  const subject = createHash("sha256").update(JSON.stringify(namespace ? [namespace, iss, sub] : [iss, sub])).digest("base64url");
  return `${provider}:${subject}`;
}

export function normalizeEmail(email: unknown) {
  if (typeof email !== "string") return null;
  const normalized = email.trim().toLowerCase();
  return normalized.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) ? normalized : null;
}

export const microsoftTenantPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;

// This namespace cannot overlap with a persistent SAML NameID, even if it is a GUID.
export function entraSamlSubject(tenantId: unknown, objectId: unknown) {
  if (typeof tenantId !== "string" || typeof objectId !== "string" ||
    !microsoftTenantPattern.test(tenantId) || !microsoftTenantPattern.test(objectId)) return null;
  return externalSubject("saml:entra", { iss: tenantId.toLowerCase(), sub: objectId.toLowerCase() });
}
