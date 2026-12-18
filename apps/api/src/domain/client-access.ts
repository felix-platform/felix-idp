import { isStringArray } from "./input.ts";

export const organizationIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function parseClientAccess({ accessMode, organizationIds }: { accessMode?: unknown; organizationIds?: unknown }) {
  if ((accessMode !== "all" && accessMode !== "members" && accessMode !== "admins") || !isStringArray(organizationIds)
    || organizationIds.some(id => !organizationIdPattern.test(id))
    || (accessMode === "all") !== (organizationIds.length === 0)) return null;
  return { accessMode, organizationIds: Array.from(new Set(organizationIds)) } as const;
}

export function permitsClientAccess(mode: string, memberships: readonly { role: string }[]) {
  switch (mode) {
    case "all": return true;
    case "members": return memberships.length > 0;
    case "admins": return memberships.some(({ role }) => role === "admin");
    default: return false;
  }
}
