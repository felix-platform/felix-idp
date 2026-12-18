import { useQuery } from "@tanstack/react-query";
import { environmentApi } from "./admin-api";

export type OrganizationRef = { id: string; name: string; role?: string; roleName?: string | null; joinedAt?: string | null; groups?: string[]; active?: boolean; canUseKey?: boolean; permissions?: string[] };
export type CustomRole = {
  slug: string; name: string; description: string; permissions: string[];
  _count: { members: number; externalMembers: number };
};
export type Organization = OrganizationRef & {
  requireSso: boolean; jitEnabled: boolean; originConnection: boolean | null; customRoles?: CustomRole[]; sso: boolean; sync: boolean; ssoProvider: "entra" | null; syncProvider: "entra" | null; domains: string[]; createdAt: string; externalId: string | null; metadata?: Record<string, string>; requireMfa: boolean; networks: string[]; memberCount: number };
export type OrganizationPage = { organizations: Organization[]; hasMore: boolean };

export const organizationsKey = ["customer-organizations"];
export const organizationOptionsKey = [...organizationsKey, "options"];

export function useOrganization(id?: string) {
  return useQuery({
    queryKey: [...organizationsKey, "detail", id], enabled: !!id, retry: false,
    queryFn: async () => (await environmentApi<OrganizationPage>("/organizations?id=" + id)).organizations.find(org => org.id === id) ?? null,
  });
}

export async function fetchOrganizationOptions() {
  const options: OrganizationRef[] = [];
  for (let page = 1; ; page++) {
    const result = await environmentApi<OrganizationPage>(`/organizations?page=${page}`);
    options.push(...result.organizations.map(({ id, name }) => ({ id, name })));
    if (!result.hasMore) return options;
  }
}
