import { parseClientUrls } from "../domain/login-methods.ts";
import { fail } from "./admin-error.ts";
import type { Input } from "./admin.ts";

const optionalLinks = ["initiateLoginUrl", "signUpUrl", "invitationUrl", "passwordResetUrl"] as const;
const durations = ["maxSessionSeconds", "idleTimeoutSeconds", "accessTokenSeconds"] as const;

export interface SessionPolicy {
  maxSessionSeconds: number;
  idleTimeoutSeconds: number | null;
  accessTokenSeconds: number | null;
  allowedOrigins: string[];
}

export type ClientSettings = SessionPolicy & Record<typeof optionalLinks[number], string | null> & {
  signOutRedirectUris: string[];
};

export function clientSettings(input: Input, issuer: URL): Partial<ClientSettings> {
  const values: Partial<ClientSettings> = {};
  for (const key of optionalLinks) {
    if (!Object.hasOwn(input, key)) continue;
    const url = input[key] === null ? null : parseClientUrls([input[key]], issuer)?.[0];
    if (url === undefined) fail("invalid_client_url");
    values[key] = url;
  }
  for (const key of ["signOutRedirectUris", "allowedOrigins"] as const) {
    if (!Object.hasOwn(input, key)) continue;
    const value = input[key];
    const originOnly = key === "allowedOrigins";
    const urls = Array.isArray(value) && !value.length ? [] : parseClientUrls(value, issuer, originOnly ? "origin" : "redirect");
    if (!urls) fail(originOnly ? "invalid_client_origin" : "invalid_client_url");
    values[key] = urls;
  }
  for (const key of durations) {
    if (!Object.hasOwn(input, key)) continue;
    const value = input[key];
    if (key !== "maxSessionSeconds" && value === null) {
      values[key] = null;
      continue;
    }
    const min = key === "maxSessionSeconds" ? 300 : 60;
    const max = key === "accessTokenSeconds" ? 86400 : 2592000;
    if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) fail("invalid_session_policy");
    values[key] = value;
  }
  return values;
}

export function checkSessionPolicy({ maxSessionSeconds, idleTimeoutSeconds, accessTokenSeconds }: Omit<SessionPolicy, "allowedOrigins">) {
  if ((idleTimeoutSeconds ?? 0) > maxSessionSeconds || (accessTokenSeconds ?? 0) > maxSessionSeconds) {
    fail("invalid_session_policy");
  }
}
