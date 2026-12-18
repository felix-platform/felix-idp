const consoleSections = ["overview", "organizations", "users", "applications", "authentication", "emails", "audit"] as const;
export const teamSections = ["profile", "team-settings", "members", "team-activity", "team-exports", "team-authentication"] as const;
export type TeamSection = typeof teamSections[number];
export const sectionNames = [...consoleSections, ...teamSections] as const;

export function dashboardPath(section: string | null) {
  return section && section !== "overview" && sectionNames.some(name => name === section)
    ? `/${section}` : "/";
}

export const dashboardPaths = sectionNames.map(dashboardPath);
export const dashboardSignInComplete = "/#signed-in";
