import { rolePattern } from "../../api/src/domain/organization-membership";
import { sectionNames, teamSections, type TeamSection } from "../../api/src/domain/dashboard-paths";
export { teamSections, type TeamSection } from "../../api/src/domain/dashboard-paths";

export function isTeamSection(section: Section): section is TeamSection {
  return teamSections.some(item => item === section);
}
export type Section = typeof sectionNames[number];

const adminOnlySections = new Set<Section>(["emails"]);

export function canViewSection(section: Section, canManage: boolean) {
  return canManage || !adminOnlySections.has(section);
}

const listOptions = {
  sso: ["enabled", "inactive", "unset"], sync: ["enabled", "inactive", "unset"],
  ssoProvider: ["entra"], syncProvider: ["entra"], users: ["assigned", "empty"],
  status: ["active", "disabled"], provider: ["password", "microsoft", "google", "saml"],
  role: ["admin", "member"], invitation: ["pending", "accepted", "expired", "revoked"],
};
export type SortField = "name" | "createdAt" | "sign-ins" | "last-sign-in";
type Order = "asc" | "desc";
export type ListFilters = Partial<Record<keyof typeof listOptions | "created", string>> & {
  sortField?: SortField;
  order?: Order;
  memberSortField?: SortField;
  memberOrder?: Order;
};

function readSort(field: unknown, order: unknown, users: boolean) {
  if (order !== "asc" && order !== "desc") return;
  if (field === "name" || field === "createdAt" || (users && (field === "sign-ins" || field === "last-sign-in"))) {
    return { field, order } as const;
  }
}

// Persist only filter and sort choices. Names and emails typed in search stay out of browser history.
export function listFilters(search: Record<string, unknown>): ListFilters {
  const filters: ListFilters = {};
  function read(...keys: (keyof typeof listOptions)[]) {
    for (const key of keys) {
      const value = search[key];
      if (typeof value === "string" && listOptions[key].includes(value)) filters[key] = value;
    }
  }
  if (search.section === "organizations" || search.section === "applications") {
    const value = search.created;
    if (typeof value === "string" && /^(?:1d|7d|14d|30d|\d{4}-\d\d-\d\d\.\.\d{4}-\d\d-\d\d)$/.test(value)) filters.created = value;
  }
  if (search.section === "organizations") read("sso", "sync", "ssoProvider", "syncProvider", "users");
  if (search.section === "users" || (search.section === "organizations" && search.organization)) {
    read("status", "provider", "invitation");
    if (search.section === "organizations" && typeof search.role === "string" && rolePattern.test(search.role)) filters.role = search.role;
  }
  if (search.section === "organizations" || search.section === "users" || search.section === "applications") {
    const sort = readSort(search.sortField, search.order, search.section === "users");
    if (sort) {
      filters.sortField = sort.field;
      filters.order = sort.order;
    }
  }
  // The organization's member list and the parent directory have independent sort orders.
  if (search.section === "organizations" && search.organization) {
    const members = readSort(search.memberSortField, search.memberOrder, true);
    if (members) {
      filters.memberSortField = members.field;
      filters.memberOrder = members.order;
    }
  }
  return filters;
}

export function adminSearch(search: Record<string, unknown>): ListFilters & {
  section?: Section;
  user?: string;
  client?: string;
  tab?: string;
  invite?: true;
  environment?: string;
  organization?: string;
} {
  const section = typeof search.section === "string" && sectionNames.some(name => name === search.section)
    ? search.section as Section
    : undefined;
  const client = typeof search.client === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(search.client)
    ? search.client : undefined;
  const user = section === "users" && typeof search.user === "string" && /^[\w:-]{1,180}$/.test(search.user) ? search.user : undefined;
  const tab = (section === "organizations" && typeof search.tab === "string" && ["sso", "directory", "people", "domains", "groups", "invitations", "roles", "keys", "events", "settings"].includes(search.tab))
    || (section === "applications" && (search.tab === "details" || search.tab === "redirects" || search.tab === "sessions" || search.tab === "credentials"))
    || (section === "authentication" && (search.tab === "providers" || search.tab === "methods"))
    || (section === "users" && (user ? ["organizations", "sessions", "events", "emails", "keys"].includes(String(search.tab)) && typeof search.tab === "string" : search.tab === "invitations"))
    ? String(search.tab) : undefined;
  const invite = section === "members" && search.invite === true ? true : undefined;
  const environment = typeof search.environment === "string" && search.environment.length <= 320
    && URL.canParse(search.environment) ? search.environment : undefined;
  const organization = (section === "users" || section === "organizations") && typeof search.organization === "string"
    && ((section === "users" && search.organization === "none") || /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(search.organization))
    ? search.organization : undefined;
  return { section, user, client, tab, invite, environment, organization, ...listFilters(search) };
}
