import { ListTimestamp } from "./list-timestamp";
import { Heading } from "@astryxdesign/core/Heading";
import { Kbd } from "@astryxdesign/core/Kbd";
import { IconButton } from "@astryxdesign/core/IconButton";
import { DashboardSecurity } from "./dashboard-security";
import { AccountAvatar } from "./account-avatar";
import { LoadingForm, LoadingPage, LoadingRows } from "./loading";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { ActionDialog } from "./action-dialog";
import { FormTextInput } from "./form-text-input";
import { DropdownMenu, DropdownMenuDivider, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { SideNav, SideNavItem } from "@astryxdesign/core/SideNav";
import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useNavigate, useSearch } from "@tanstack/react-router";
import { Activity, ArrowUpRight, Building, ChevronDown, CircleUserRound, Layers, LayoutGrid, LogOut, Mail, Menu as MenuIcon, PanelLeftClose, PanelLeftOpen, Search, Settings, ShieldCheck, UserRound, Users, type LucideIcon } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { canViewSection, isTeamSection, type adminSearch, type Section } from "./admin-search";
import { useResourceLink } from "./resource-ui";
import { ListViewer, clearListPositions } from "./list-position";
import { api, AdminError, environmentApi } from "./admin-api";
import { TeamMembers, teamMembersKey, teamRoleLabels, type TeamIdentity } from "./admin-team";
import { auditLabels, type AuditEvent } from "./audit-labels";
import { UsersSection } from "./users";
import { accountsKey } from "./account-directory";
import { ClientSettings } from "./applications";
import { LoginSettings, MailSettings } from "./admin-settings";
import { useWorkspace, workspaceOrganizationName, WorkspaceSwitcher } from "./admin-workspace";
import { WorkspaceOverview } from "./admin-overview";
import { TeamDetails } from "./team-details";
import { Organizations } from "./organizations";
import { organizationsKey } from "./organization-options";
import { TeamSettingsLayout, TeamProfile, TeamAuthentication, TeamExport, teamPages } from "./team-settings";
import { SignInMethods, SignInScreen, type LoginMethods } from "./sign-in-screen";

type AdminSession = { pending: true } | (TeamIdentity & { pending?: false });
const sections = {
  overview: { label: "概要", icon: LayoutGrid },
  organizations: { label: "組織", icon: Building },
  users: { label: "ユーザー", icon: UserRound },
  ...teamPages,
  applications: { label: "アプリケーション", icon: Layers },
  authentication: { label: "認証", icon: ShieldCheck },
  emails: { label: "Emails", icon: Mail },
  audit: { label: "監査ログ", icon: Activity },
} satisfies Record<Section, { label: string; icon: LucideIcon }>;
const navigation = [
  { sections: ["overview", "organizations", "users", "applications"] },
  { label: "プロダクト", sections: ["authentication", "audit"] },
  { label: "開発者", sections: ["emails"] },
] as const;
const consolePanel = "border-[color:var(--color-border)] bg-[color:var(--color-background-surface)] text-[color:var(--color-text-primary)]";

function ConsoleNavigation({ active, canManage, compact = false, onCompactChange, onNavigate, footer }: {
  active: Section;
  canManage: boolean;
  compact?: boolean;
  onCompactChange?: (compact: boolean) => void;
  onNavigate?: () => void;
  footer: ReactNode;
}) {
  const link = useResourceLink();
  return (
    <SideNav className="console-navigation" style={{ width: "100%" }} footer={footer}
      collapsible={onCompactChange ? { isCollapsed: compact, onCollapsedChange: onCompactChange, hasButton: false } : false}>
      <div className="console-nav-groups">
        {navigation.map(group => {
          const visible = group.sections.filter(id => canViewSection(id, canManage));
          if (!visible.length) return null;
          return <div key={group.sections[0]} className="console-nav-group">
            {"label" in group && !compact && <p className="mb-1 px-2 text-xs font-medium text-(--color-text-secondary)">{group.label}</p>}
            {visible.map(id => {
              const { label, icon: Icon } = sections[id];
              const target = link(id === "overview" ? {} : { section: id });
              return <SideNavItem key={id} className="console-page-link" isSelected={active === id}
                label={label} icon={<Icon aria-hidden="true" size={16} strokeWidth={1.5} />}
                href={target.href} onClick={event => {
                  target.onClick(event);
                  if (event.defaultPrevented) onNavigate?.();
                }} />;
            })}
          </div>;
        })}
      </div>
    </SideNav>
  );
}

const teamMenuItem = "min-h-10 gap-2.5 rounded-md px-2.5 py-1.5 text-sm leading-normal";

function ConsoleTeamFooter({ onMembers, onSettings, onSignOut, signingOut }: {
  onMembers: () => void;
  onSettings: () => void;
  onSignOut: () => void;
  signingOut: boolean;
}) {
  const workspace = useWorkspace();
  if (workspace.isPending) return null;
  const organization = workspace.data ? workspaceOrganizationName(workspace.data) : null;
  const label = organization ?? "運営組織";
  const activeAdminCount = workspace.isError ? undefined : workspace.data?.activeAdminCount;
  const mark = <span aria-hidden="true" className="console-team-mark">
    {organization ? Array.from(organization)[0]?.toUpperCase() : <Layers size={16} />}
  </span>;

  return (
    <div className="console-team-footer">
      <DropdownMenu
        presentation="popover"
        placement="above"
        alignment="start"
        className="min-w-44 p-1.5"
        header={
          <div className="console-team-summary border-b border-(--color-border)">
            {mark}
            <span className="console-team-details">
              <strong>{label}</strong>
              {typeof activeAdminCount === "number" && <small>有効なメンバー {activeAdminCount}人</small>}
            </span>
          </div>
        }
        renderTrigger={(props) => (
          <Button variant="ghost" size="sm" type="button" {...props} label={`${label} のメニュー`} className="console-team-trigger">
            <span className="console-team-row">
              {mark}
              <span className="console-team-label">{label}</span>
              <ChevronDown aria-hidden="true" size={15} className="console-team-chevron" />
            </span>
          </Button>
        )}
      >
        <DropdownMenuItem className={teamMenuItem} onClick={onMembers} label="メンバー" icon={<Users aria-hidden="true" size={16} />} />
        <DropdownMenuItem className={teamMenuItem} onClick={onSettings} label="チーム設定" icon={<Settings aria-hidden="true" size={16} />} />
        <DropdownMenuDivider className="my-1" />
        <DropdownMenuItem
          className={teamMenuItem}
          onClick={onSignOut}
          isDisabled={signingOut}
          label="ログアウト"
          icon={<LogOut aria-hidden="true" size={16} />}
        />
      </DropdownMenu>
    </div>
  );
}

const searchPages = [
  { section: "overview", keywords: "overview OIDC issuer discovery" },
  { section: "organizations", keywords: "organizations 顧客 ドメイン SAML SCIM SSO Directory Sync" },
  { section: "users", keywords: "users アカウント 発行 無効化 セッション" },
  { section: "profile", keywords: "profile 表示名" },
  { section: "team-settings", keywords: "team settings 運営組織 チーム設定" },
  { section: "members", keywords: "team members チーム設定 管理者 メンバーを追加" },
  { section: "applications", keywords: "applications コールバック URL リダイレクト クライアント ID シークレット" },
  { section: "authentication", tab: "methods", label: "ログイン方式", keywords: "authentication メール ワンタイムコード パスワード" },
  { section: "authentication", tab: "providers", label: "外部プロバイダー", keywords: "authentication Microsoft Google" },
  { section: "emails", keywords: "email メール送信 Amazon SES Cloudflare Resend SendGrid SMTP Microsoft Graph" },
  { section: "audit", keywords: "audit イベント ログ" },
] as const;

function ConsoleSearch({ canManage }: { canManage: boolean }) {
  const navigate = useNavigate({ from: "/" });
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ K" : "Ctrl K";
  const terms = searchText.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const results = searchPages.flatMap(page => {
    if (!canViewSection(page.section, canManage)) return [];
    const { label: sectionLabel, icon } = sections[page.section];
    const label = "label" in page ? page.label : sectionLabel;
    const searchable = `${label} ${sectionLabel} ${page.keywords}`.toLowerCase();
    if (!terms.every(term => searchable.includes(term))) return [];
    const search: ReturnType<typeof adminSearch> = page.section === "overview" ? {} : { section: page.section };
    if ("tab" in page) search.tab = page.tab;
    return [{ label, icon, search }];
  });

  useEffect(() => {
    function onSearchShortcut(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "k") return;
      event.preventDefault();
      if (open) input.current?.focus();
      else setOpen(true);
    }
    window.addEventListener("keydown", onSearchShortcut);
    return () => window.removeEventListener("keydown", onSearchShortcut);
  }, [open]);

  function changeOpen(nextOpen: boolean) {
    setOpen(nextOpen);
    if (!nextOpen) setSearchText("");
  }

  function openFirstResult(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!results[0]) return;
    changeOpen(false);
    void navigate({ to: "/", search: results[0].search });
  }

  return (
    <>
      <Button variant="ghost" size="sm" type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => changeOpen(true)} ref={trigger} className="console-search-trigger" label="設定を検索" aria-keyshortcuts="Meta+K Control+K">
        <span className="flex items-center gap-2 whitespace-nowrap">
          <Search size={16} aria-hidden="true" />
          <span className="hidden sm:inline">設定を検索</span>
          <Kbd keys={shortcut} className="hidden md:inline" aria-hidden="true" />
        </span>
      </Button>
      <ActionDialog
        open={open}
        title="設定を検索"
        width={480}
        onClose={() => changeOpen(false)}
        firstField={input}
        returnTo={trigger}
      >
        <form className="px-5 pb-4" role="search" onSubmit={openFirstResult}>
          <FormTextInput
            label="設定名またはキーワード"
            isLabelHidden
            ref={input}
            type="search"
            startIcon="search"
            value={searchText}
            onChange={(value) => setSearchText(value)}
            placeholder="例 コールバック URL、Microsoft"
            maxLength={100}
            containerClassName="w-full"
          />
          {results.length ? (
            <ul aria-label="検索結果" className="mt-2 max-h-[min(20rem,45dvh)] overflow-auto">
              {results.map(({ label, icon: Icon, search }) => (
                <li key={label}>
                  <Link
                    to="/"
                    search={search}
                    activeOptions={{ exact: true }}
                    onClick={() => changeOpen(false)}
                    className="flex min-h-10 items-center gap-2.5 rounded-md px-2.5 text-sm text-[color:var(--color-text-primary)] hover:bg-[color:var(--color-overlay-hover)] focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[color:var(--color-text-accent)]"
                  >
                    <Icon size={16} aria-hidden="true" />
                    <span>{label}</span>
                    <ArrowUpRight
                      size={14}
                      aria-hidden="true"
                      className="ml-auto text-[color:var(--color-text-secondary)]"
                    />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="px-1 py-4 text-sm text-[color:var(--color-text-secondary)]">
              一致する設定はありません。
            </p>
          )}
        </form>
      </ActionDialog>
    </>
  );
}


const sessionKey = ["admin-session"];
export function Admin() {
  const { section = "overview" } = useSearch({ from: "/" });
  const session = useQuery({
    queryKey: sessionKey,
    queryFn: async () => {
      try {
        return await api<AdminSession>("/session");
      } catch (error) {
        if (error instanceof AdminError && error.status === 401) {
          clearListPositions();
          return null;
        }
        throw error;
      }
    },
    retry: false,
    refetchOnWindowFocus: false,
  });
  const allowed = canViewSection(section, !session.data?.pending && session.data?.role === "admin");
  const title = session.data === null ? "ログイン" : sections[allowed ? section : "overview"].label;
  useEffect(() => {
    const previousTitle = document.title;
    document.title = `${title} · Felix IdP`;
    return () => { document.title = previousTitle; };
  }, [title]);
  if (session.isPending) return <LoadingPage />;
  if (session.data?.pending) return <DashboardSecurity pending />;
  if (session.data && !allowed) return <Navigate to="/" search={{}} replace />;
  if (session.data) return <AdminAccounts viewer={session.data} section={section} />;

  return (
    <SignInScreen title="Felix IdPにサインイン">
      {session.isError && <ConsoleError>管理画面を読み込めませんでした。</ConsoleError>}
      {session.data === null && <AdminLogin />}
    </SignInScreen>
  );
}

function AdminLogin() {
  const query = useQueryClient();
  const methods = useQuery({
    queryKey: ["admin-login-methods"],
    queryFn: () => api<LoginMethods>("/login-methods"),
    retry: 1,
  });
  const error = new URLSearchParams(window.location.search).get("error");
  const provider = error === "microsoft" ? "Microsoft" : error === "google" ? "Google" : error === "saml" ? "SSO" : null;
  return (
    <>
      {provider && <Banner role="alert" status="error" title={provider + "でサインインできませんでした。連携済みの管理者アカウントを選んで、もう一度お試しください。"} />}
      {(methods.isPending || (methods.isFetching && !methods.data)) && <LoadingForm />}
      {methods.isError && !methods.isFetching && (
        <>
          <ConsoleError>ログイン方式を読み込めませんでした。</ConsoleError>
          <Button type="button" label="再試行" onClick={() => void methods.refetch()} />
        </>
      )}
      {methods.data && <SignInMethods admin methods={methods.data} onSignIn={() => {
        void query.invalidateQueries({ queryKey: sessionKey });
      }} />}
    </>
  );
}

function AdminAccounts({ viewer, section }: { viewer: TeamIdentity; section: Section }) {
  const canManage = viewer.role === "admin";
  // Scope form state to the exact record and tab, including browser back/forward.
  // Searches and sorting have their own state and must not unmount the directory.
  const { environment, organization, user, client, tab } = useSearch({ from: "/" });
  const resourceId = section === "organizations" ? organization : section === "users" ? user : client;
  const resourceKey = JSON.stringify([viewer.id, canManage, environment, resourceId, tab]);
  const query = useQueryClient();
  const navigate = useNavigate({ from: "/" });
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [navigationCompact, setNavigationCompact] = useState(false);
  const signOut = useMutation({
    mutationFn: () => api("/session", "DELETE"),
    onSuccess: () => {
      clearListPositions();
      query.removeQueries({ queryKey: ["scoped-keys"] });
      query.removeQueries({ queryKey: ["user-emails"] });
      query.setQueryData(sessionKey, null);
      query.removeQueries({ queryKey: accountsKey });
      query.removeQueries({ queryKey: ["organization-members"] });
      query.removeQueries({ queryKey: ["admin-user-invitations"] });
      query.removeQueries({ queryKey: organizationsKey });
      query.removeQueries({ queryKey: teamMembersKey });
      query.removeQueries({ queryKey: ["admin-settings"] });
      query.removeQueries({ queryKey: ["admin-audit"] });
    },
    onError: (error) => {
      if (error instanceof AdminError && error.status === 401) void query.invalidateQueries({ queryKey: sessionKey });
    },
  });
  function openTeamPage(target: "members" | "team-settings" | "profile") {
    setNavigationOpen(false);
    if (section !== target) void navigate({ to: "/", search: { section: target } });
  }

  function logOut() {
    setNavigationOpen(false);
    signOut.mutate();
  }

  if (isTeamSection(section)) return (
    <TeamSettingsLayout section={section}>
      {section === "members" && <TeamMembers viewerId={viewer.id} canManage={canManage} />}
      {section === "profile" && <div className="mx-auto w-full max-w-3xl">
        <TeamProfile key={viewer.id} viewer={viewer} />
        <DashboardSecurity />
      </div>}
      {section === "team-settings" && <div className="mx-auto w-full max-w-3xl">
        <TeamDetails admin={canManage} />
      </div>}
      {section === "team-activity" && <AuditLog team />}
      {section === "team-exports" && <TeamExport />}
      {section === "team-authentication" && <TeamAuthentication canManage={canManage} />}
    </TeamSettingsLayout>
  );

  const viewerLabel = viewer.displayName?.trim() || viewer.email;
  const teamFooter = <ConsoleTeamFooter onMembers={() => openTeamPage("members")} onSettings={() => openTeamPage("team-settings")}
    onSignOut={logOut} signingOut={signOut.isPending} />;

  return (
    <div className="console-shell" data-navigation-compact={navigationCompact}>
      <a className="console-skip-link" href="#console-content">メインコンテンツへ</a>
      <header className="console-header">
        <div className="console-header-brand">
          <>
        <IconButton variant="ghost" size="sm" type="button" aria-haspopup="dialog" aria-expanded={navigationOpen} onClick={() => setNavigationOpen(true)} label="ナビゲーションを開く" className="console-mobile-toggle" icon={<MenuIcon size={19} aria-hidden="true" />} />
        <Drawer
          side="start"
          isOpen={navigationOpen}
          inert={!navigationOpen}
          onOpenChange={setNavigationOpen}
          label="Felix IdP"
          width="min(280px, 85vw)"
          className="console-navigation-sheet max-w-[min(280px,85vw)] border-[color:var(--color-border)] bg-[color:var(--color-background-card)] text-[color:var(--color-text-primary)]"
        >
          <DrawerHeader title="Felix IdP" onOpenChange={setNavigationOpen} />
          <ConsoleNavigation active={section} canManage={canManage} onNavigate={() => setNavigationOpen(false)} footer={teamFooter} />
        </Drawer>
      </>
          <Link to="/" search={{}} activeOptions={{ exact: true }} aria-label="Felix IdP 概要" className="console-brand">
            Felix IdP
          </Link>
          <IconButton variant="ghost" size="sm" type="button" className="console-desktop-toggle"
            label={navigationCompact ? "サイドバーを展開" : "サイドバーを折りたたむ"}
            aria-expanded={!navigationCompact} aria-controls="console-sidebar"
            onClick={() => setNavigationCompact(!navigationCompact)}
            icon={navigationCompact ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />} />
        </div>
        <div className="min-w-0">
          <WorkspaceSwitcher admin={canManage} />
        </div>
        <div className="console-header-actions">
        <ConsoleSearch canManage={canManage} />
        <DropdownMenu
          presentation="popover"
          placement="below"
          alignment="end"
          menuWidth={224}
          header={
            <div className="max-w-72 px-2 pt-1.5 text-sm leading-5 font-normal wrap-anywhere text-(--color-text-secondary)">
              <div className="text-(--color-text-primary)">{viewer.email}</div>
              {teamRoleLabels[viewer.role]}
            </div>
          }
          renderTrigger={(props) => (
            <Button variant="ghost" size="sm" type="button" {...props} label="アカウントメニュー" className="console-profile">
              <span className="flex items-center gap-1.5">
                <AccountAvatar label={viewerLabel} avatarUrl={viewer.avatarUrl} />
                <ChevronDown aria-hidden="true" size={14} className="hidden sm:block" />
              </span>
            </Button>
          )}
        >
          <DropdownMenuDivider />
          <DropdownMenuItem
            onClick={() => openTeamPage("profile")}
            label="プロフィール"
            icon={<CircleUserRound aria-hidden="true" size={16} />}
          />
          <DropdownMenuItem
            onClick={logOut}
            isDisabled={signOut.isPending}
            label="ログアウト"
            icon={<LogOut aria-hidden="true" size={16} />}
          />
        </DropdownMenu>
        </div>
      </header>
      <aside id="console-sidebar" className="console-sidebar hidden lg:block">
        <ConsoleNavigation active={section} canManage={canManage} compact={navigationCompact} onCompactChange={setNavigationCompact} footer={teamFooter} />
      </aside>
      <main id="console-content" tabIndex={-1} className="console-main">
        <div className="console-content" data-resource={["organizations", "users", "applications"].includes(section) ? section : undefined}>
        {signOut.error && <div className="mb-4"><ErrorMessage error={signOut.error} /></div>}
        {section === "overview" && <WorkspaceOverview canManage={canManage} label={viewerLabel} avatarUrl={viewer.avatarUrl} />}
        <ListViewer value={viewer.id}>
        {section === "organizations" && <Organizations key={resourceKey} canManage={canManage} />}
        {section === "applications" && <ClientSettings key={resourceKey} canManage={canManage} />}
        {section === "authentication" && <LoginSettings canManage={canManage} />}
        {section === "emails" && <MailSettings />}
        {section === "audit" && <AuditLog />}
        {section === "users" && <UsersSection key={resourceKey} canManage={canManage} />}
        </ListViewer>
        </div>
      </main>
    </div>
  );
}

function ErrorMessage({ error }: { error: Error }) {
  return <ConsoleError>{error.message}</ConsoleError>;
}

function ConsoleError({ children }: { children: ReactNode }) {
  return <Banner status="error" role="alert" title={children} />;
}

const auditCell = "px-4 py-2.5 text-start align-top";

function AuditLog({ team = false }: { team?: boolean }) {
  const [cursors, setCursors] = useState<(string | undefined)[]>([undefined]);
  const cursor = cursors.at(-1);
  const params = new URLSearchParams();
  if (cursor) params.set("before", cursor);
  if (team) params.set("scope", "team");
  const audit = useQuery({
    queryKey: ["admin-audit", team, cursor],
    queryFn: () => (team ? api : environmentApi)<{ events: AuditEvent[]; next: string | null }>(
      `/audit?${params}`),
    retry: false,
  });
  const events = audit.data?.events ?? [];
  return (
    <section aria-labelledby="audit-heading">
      <div className="console-page-header">
        <div>
          <Heading level={1} id="audit-heading">{team ? "アクティビティログ" : "監査ログ"}</Heading>
          <p>{team ? "チームメンバーのサインインとチーム設定の変更を確認できます。" : "ログインや管理設定の変更を時系列で確認します。"}</p>
        </div>
      </div>
      <Card padding={0} className={`border ${consolePanel}`}>
        {audit.isPending && <LoadingRows />}
        {audit.error && (
          <div className="p-5">
            <ErrorMessage error={audit.error} />
          </div>
        )}
        {audit.data?.events.length === 0 && <p className="p-5 text-sm">監査ログはありません。</p>}
        {events.length > 0 && <>
          <ol role="list" aria-label="監査ログ一覧" className="divide-y divide-(--color-border) lg:hidden">
            {events.map(event => (
              <li key={event.id} className="space-y-2 px-4 py-3 text-sm">
                <ListTimestamp value={event.createdAt} />
                <p className="wrap-anywhere font-medium">{auditLabels[event.action] ?? event.action}</p>
                <dl className="space-y-1">
                  <div>
                    <dt className="text-xs text-(--color-text-secondary)">操作したアカウント</dt>
                    <dd className="wrap-anywhere" title={event.actor === event.actorLabel ? undefined : event.actor ?? undefined}>
                      {event.actorLabel ?? event.actor ?? "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-(--color-text-secondary)">対象</dt>
                    <dd className="wrap-anywhere">{event.target ?? "—"}</dd>
                  </div>
                </dl>
              </li>
            ))}
          </ol>
          <div className="hidden lg:block"><Table aria-label="監査ログ一覧" className="w-full min-w-[42rem] table-fixed text-sm">
            <TableHeader className="bg-(--color-background-card) text-(--color-text-secondary)">
              <TableRow>
                <TableHeaderCell scope="col" className={`w-40 ${auditCell}`}>日時</TableHeaderCell>
                <TableHeaderCell scope="col" className={`w-44 ${auditCell}`}>操作</TableHeaderCell>
                <TableHeaderCell scope="col" className={`w-[28%] ${auditCell}`}>操作したアカウント</TableHeaderCell>
                <TableHeaderCell scope="col" className={auditCell}>対象</TableHeaderCell>
              </TableRow>
            </TableHeader>
            <TableBody className="[&_td]:border-t [&_td]:border-(--color-border)">
              {events.map((event) => (
                <TableRow key={event.id}>
                  <TableCell className={`whitespace-nowrap tabular-nums ${auditCell}`}>
                    <ListTimestamp value={event.createdAt} />
                  </TableCell>
                  <TableCell className={`wrap-anywhere ${auditCell}`}>{auditLabels[event.action] ?? event.action}</TableCell>
                  <TableCell className={`wrap-anywhere ${auditCell}`}>
                    <span title={event.actor === event.actorLabel ? undefined : (event.actor ?? undefined)}>
                      {event.actorLabel ?? event.actor ?? "—"}
                    </span>
                  </TableCell>
                  <TableCell className={`wrap-anywhere ${auditCell}`}>{event.target ?? "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table></div>
        </>}
      </Card>
      {(cursors.length > 1 || audit.data?.next) && (
        <nav aria-label="監査ログのページ切り替え" className="mt-4 flex justify-end gap-3">
          <Button
            variant="secondary"
            size="sm"
            isDisabled={cursors.length <= 1}
            onClick={() => setCursors(cursors.slice(0, -1))}
            label="前へ"
          />
          <Button
            variant="secondary"
            size="sm"
            isDisabled={!audit.data?.next}
            onClick={() => setCursors([...cursors, audit.data?.next ?? undefined])}
            label="次へ"
          />
        </nav>
      )}
    </section>
  );
}
