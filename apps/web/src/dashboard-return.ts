import { defaultParseSearch, defaultStringifySearch } from "@tanstack/react-router";
import { dashboardPath, dashboardSignInComplete } from "../../api/src/domain/dashboard-paths";
import { adminSearch } from "./admin-search";

const pageKey = "aiquis:dashboard-return";
const lifetime = 10 * 60 * 1000;

// Keep only recognized dashboard state in this tab. Never pass a return URL to the provider.
export function rememberDashboardPage() {
  try {
    const page = adminSearch({ ...defaultParseSearch(location.search), section: location.pathname.slice(1) });
    sessionStorage.setItem(pageKey, JSON.stringify({ page, expiresAt: Date.now() + lifetime }));
  } catch { /* Sign-in still works when browser storage is disabled. */ }
}

// Consume the marker before the router reads the URL, including when storage is unavailable.
export function restoreDashboardPage() {
  if (location.pathname + location.search + location.hash !== dashboardSignInComplete) return;
  let path = "/";
  try {
    const raw = sessionStorage.getItem(pageKey);
    sessionStorage.removeItem(pageKey);
    const saved = raw && JSON.parse(raw);
    if (saved?.expiresAt > Date.now() && saved.page) {
      const { section, ...params } = adminSearch(saved.page);
      path = dashboardPath(section ?? null) + defaultStringifySearch(params);
    }
  } catch { /* Invalid or unavailable state falls back to the overview. */ }
  history.replaceState(history.state, "", path);
}
