import { Banner } from "@astryxdesign/core/Banner";
import { issuerPath } from "./issuer-path";
import { DashboardSecurity, type FactorState } from "./dashboard-security";
import { LoadingForm, LoadingPage } from "./loading";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { createRootRoute, createRoute, createRouter, lazyRouteComponent, Outlet, retainSearchParams, RouterProvider } from "@tanstack/react-router";
import { createRoot } from "react-dom/client";
import { LayerProvider } from "@astryxdesign/core/Layer";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import japanese from "@astryxdesign/core/locales/ja-JP.generated.js";
import { Theme } from "@astryxdesign/core/theme";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import "./styles.css";
import { dashboardPath, dashboardPaths } from "../../api/src/domain/dashboard-paths";
import { adminSearch, listFilters } from "./admin-search";
import { restoreDashboardPage } from "./dashboard-return";
import { SignInMethods, SignInScreen, type LoginMethods } from "./sign-in-screen";

const errors = {
  credentials: "ログイン情報を確認してください。",
  sso: "SSOの接続先を特定できませんでした。勤務先のメールアドレスを確認するか、管理者にお問い合わせください。",
  provider: "外部アカウントでログインできませんでした。もう一度お試しください。",
  busy: "ログインが混み合っています。少し待ってからお試しください。",
};

type Interaction = LoginMethods & { active: boolean; factor?: FactorState };

const rootRoute = createRootRoute({ component: Outlet });
const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sign-in",
  validateSearch: (search: Record<string, unknown>) => ({
    error: typeof search.error === "string" && Object.hasOwn(errors, search.error)
      ? search.error as keyof typeof errors
      : undefined,
  }),
  component: SignIn,
});
const adminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  pendingMs: 0,
  pendingMinMs: 0,
  pendingComponent: LoadingPage,
  validateSearch: adminSearch,
  search: { middlewares: [
    ({ search, next }) => {
      const target = next(search);
      if (target.section !== search.section || target.environment !== search.environment) return target;
      // Member filters belong to one organization, not to its siblings.
      const source = target.organization === search.organization ? search : { ...search, organization: undefined };
      return { ...listFilters(source), ...target };
    },
    retainSearchParams(["environment"]),
  ] },
  component: lazyRouteComponent(() => import("./admin"), "Admin"),
});
const invitationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/invitation",
  component: lazyRouteComponent(() => import("./accept-invitation"), "AcceptInvitation"),
});
restoreDashboardPage();
const router = createRouter({
  basepath: issuerPath || "/",
  routeTree: rootRoute.addChildren([signInRoute, adminRoute, invitationRoute]),
  // Keep the dashboard shell mounted while navigating between sections.
  rewrite: {
    input: ({ url }) => {
      if (url.pathname === "/") url.searchParams.delete("section");
      else if (dashboardPaths.includes(url.pathname)) {
        url.searchParams.set("section", url.pathname.slice(1));
        url.pathname = "/";
      }
      return url;
    },
    output: ({ url }) => {
      if (url.pathname === "/") {
        url.pathname = dashboardPath(url.searchParams.get("section"));
        url.searchParams.delete("section");
      }
      return url;
    },
  },
});
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

const queryClient = new QueryClient();
createRoot(document.getElementById("root")!).render(
  <InternationalizationProvider locale="ja-JP" messages={{ "ja-JP": japanese }} overrides={{ "ja-JP": {
    "@astryx.multiSelector.createOption": "「{query}」を追加",
    "@astryx.multiSelector.optionCreated": "「{label}」を追加しました",
    "@astryx.multiSelector.selectedCount": "{count, number}件を選択中",
  } }}>
    <Theme theme={neutralTheme} mode="dark">
      <QueryClientProvider client={queryClient}>
        <LayerProvider toast={{ position: "bottomStart" }}>
          <RouterProvider router={router} />
        </LayerProvider>
      </QueryClientProvider>
    </Theme>
  </InternationalizationProvider>,
);

async function loadInteraction(): Promise<Interaction> {
  const result = await fetch(issuerPath + "/sign-in/interaction", { credentials: "same-origin" });
  if (!result.ok) throw new Error("Failed to load sign-in");
  return result.json();
}

function SignIn() {
  const { error } = signInRoute.useSearch();
  const interaction = useQuery({
    queryKey: ["sign-in-interaction"],
    queryFn: loadInteraction,
    retry: false,
    refetchOnWindowFocus: false,
  });
  return (
    <SignInScreen title="サインイン">
      {interaction.isPending && <LoadingForm />}
      {interaction.isError && <Banner status="error" role="alert" title="ログイン画面を読み込めませんでした。ページを再読み込みしてください。" />}
      {interaction.isSuccess && !interaction.data.active && <Banner role="status" status="info" title="ご利用のアプリからログインを開始してください。" />}
      {interaction.data?.factor ? <DashboardSecurity pending app={interaction.data.factor} /> : interaction.data?.active && <>
        {error && <Banner status="error" role="alert" title={errors[error]} />}
        <SignInMethods methods={interaction.data} onSignIn={({ redirect }) => {
          if (redirect) window.location.assign(redirect);
        }} />
      </>}
    </SignInScreen>
  );
}
