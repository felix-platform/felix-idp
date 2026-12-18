export interface Membership {
  id: string;
  name: string;
  /** A built-in role or an organization-specific role slug. */
  role: string;
  roleName: string | null;
  permissions: string[];
  active: boolean;
}
export interface ValidatedApiKey {
  id: string;
  expiresAt: string | null;
  permissions: string[];
  owner: { type: "organization"; id: string } | { type: "user"; id: string; organizationId: string; role: string };
}
export interface Organization {
  id: string;
  name: string;
  domains: string[];
  createdAt: string;
  externalId: string | null;
  memberCount: number;
}
export interface User {
  id: string;
  email: string | null;
  name: string | null;
  provider: string;
  disabledAt: string | null;
  organizations: Membership[];
  createdAt: string | null;
  signInCount: number;
  lastSignInAt: string | null;
}
export interface Application { id: string; name: string; redirectUris: string[] }
export interface PageOptions { page?: number; q?: string }
export interface UserFilters extends PageOptions {
  status?: "active" | "disabled";
  organizationId?: string;
  sort?: "sign-ins" | "last-sign-in" | "created";
  direction?: "asc" | "desc";
}

export class FelixApiError extends Error {
  constructor(public readonly status: number, public readonly retryAfter: string | null) {
    super("Felix IdP API HTTP " + status);
    this.name = "FelixApiError";
  }
}

export function directoryQuery({ page = 1, q = "", status, organizationId, sort, direction }: UserFilters) {
  if (!Number.isSafeInteger(page) || page < 1) throw new TypeError("Invalid page");
  const params = new URLSearchParams({ page: String(page), q });
  for (const [key, value] of Object.entries({ status, organizationId, sort, direction })) {
    if (value !== undefined) params.set(key, value);
  }
  return params;
}
