import { Banner } from "@astryxdesign/core/Banner";
import { Heading } from "@astryxdesign/core/Heading";
import { AccountAvatar } from "./account-avatar";
import { Selector } from "@astryxdesign/core/Selector";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { useToast } from "@astryxdesign/core/Toast";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { AppWindow, ArrowUpRight, ChevronRight, CodeXml, Copy, List, Mail, Network, Plus, ShieldCheck, UsersRound } from "lucide-react";
import { useState } from "react";
import { canViewSection } from "./admin-search";
import { AdminError, environmentApi } from "./admin-api";
import { clientsKey, useApplications } from "./applications";
import { useEnterpriseConnections } from "./admin-settings";
import { useWorkspace } from "./admin-workspace";

const panel = "min-w-0 border border-(--color-border) bg-(--color-background-surface) text-(--color-text-primary)";
const supportingText = "text-sm leading-relaxed text-(--color-text-secondary)";
const overviewLinks = [
  { section: "authentication", title: "ログイン方式", detail: "メールやパスワードなどのログイン方式を確認する", icon: ShieldCheck },
  { section: "applications", title: "アプリケーション", detail: "接続アプリとコールバックURLを確認する", icon: AppWindow },
  { section: "emails", title: "Emails", detail: "SMTPやMicrosoft Graphを設定する", icon: Mail },
] as const;
const number = new Intl.NumberFormat("ja-JP");

type OverviewSummary = {
  accounts: number;
  signInsLast7Days: number;
  auditEventsLast7Days: number;
};

type OverviewClient = { id: string; name: string; preview?: string };
type ClientCredentials = { clientId: string; secret: string };

function envValue(value: string) {
  if (!/[\s#'"`]/.test(value)) return value;
  const quote = ["'", '"', "`"].find(candidate => !value.includes(candidate));
  if (!quote) throw new Error("この値は.env形式でコピーできません。");
  return quote + value + quote;
}

function ClientEnvironment({ issuer, client, canManage, pending, setPending }: {
  issuer: string;
  client: OverviewClient;
  canManage: boolean;
  pending: boolean;
  setPending: (pending: boolean) => void;
}) {
  const toast = useToast();
  const midpoint = Math.ceil(issuer.length / 2);
  const copyLabel = canManage ? "環境変数" : "テンプレート";

  async function copyEnvironment() {
    if (pending) return;
    setPending(true);
    try {
      const { clientId, secret } = canManage
        ? await environmentApi<ClientCredentials>(`/clients/${encodeURIComponent(client.id)}/credentials`, "POST")
        : { clientId: client.id, secret: "" };
      await navigator.clipboard.writeText(`AIQUIS_IDP_ISSUER=${envValue(issuer)}\nAIQUIS_IDP_CLIENT_ID=${envValue(clientId)}\nAIQUIS_IDP_CLIENT_SECRET=${envValue(secret)}\n`);
      toast({ body: copyLabel + "をコピーしました。" });
    } catch (error) {
      toast({ type: "error", body: error instanceof AdminError ? error.message : copyLabel + "をコピーできませんでした。" });
    } finally {
      setPending(false);
    }
  }

  return <div className="min-w-0 overflow-hidden rounded-lg border border-(--color-border) bg-(--color-background-body)">
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-(--color-border) bg-(--color-background-card) px-3 py-1.5">
      <code className="text-sm font-medium">.env</code>
      <Button size="sm" variant="ghost" icon={<Copy aria-hidden="true" size={15} />}
        aria-label={`${client.name}の${copyLabel}をコピー`} isDisabled={pending} onClick={copyEnvironment}
        label={canManage ? "コピー" : "テンプレートをコピー"} />
    </div>
    <pre className="whitespace-pre-wrap wrap-anywhere px-3 py-3 font-mono text-xs leading-relaxed"><code className="block">
      <span className="flex whitespace-nowrap" title={issuer}>
        <span className="truncate">AIQUIS_IDP_ISSUER={issuer.slice(0, midpoint)}</span>
        <span className="flex min-w-0 justify-end overflow-hidden">
          <span className="shrink-0">{issuer.slice(midpoint)}</span>
        </span>
      </span>
      <span className="block">AIQUIS_IDP_CLIENT_ID={client.id}</span>
      <span className="block">AIQUIS_IDP_CLIENT_SECRET={canManage ? client.preview : ""}</span>
    </code></pre>
  </div>;
}

function DashboardEnvironment({ issuer, canManage }: { issuer?: string; canManage: boolean }) {
  const applications = useApplications(!canManage && Boolean(issuer));
  const previews = useQuery({
    queryKey: [...clientsKey, "credential-previews", issuer],
    queryFn: () => environmentApi<OverviewClient[]>("/clients/credential-previews"),
    enabled: canManage && Boolean(issuer),
    retry: false,
  });

  const { client } = useSearch({ from: "/" });
  const [selectedId, setSelectedId] = useState(client ?? "");
  const [pending, setPending] = useState(false);
  const source = canManage ? previews : applications;
  const clients: OverviewClient[] = source.data ?? [];
  const selected = clients.find(client => client.id === selectedId) ?? clients[0];

  return <Card padding={5} className={panel + " h-full"}>
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading level={2} className="flex items-center gap-2 text-base font-semibold"><CodeXml size={18} aria-hidden="true" /> 環境変数</Heading>
        {selected && <Selector
          label="アプリケーション"
          isLabelHidden
          value={selected.id}
          options={clients.map(({ id, name }) => ({ value: id, label: name }))}
          onChange={setSelectedId}
          isDisabled={pending}
          placement="below"
          containerClassName="w-48 max-w-full"
        />}
      </div>
      <p className={supportingText}>{canManage ? "接続アプリに設定する環境変数をコピーできます。" : "閲覧者はシークレットが空欄のテンプレートをコピーできます。"}</p>
      {issuer && selected && <ClientEnvironment key={`${issuer}/${selected.id}`}
        issuer={issuer} client={selected} canManage={canManage} pending={pending} setPending={setPending} />}
      {issuer && source.isPending && <Skeleton width="100%" height={128} />}
      {source.isError && <Banner status="error" role="alert" title="アプリケーションを読み込めませんでした。" />}
      {source.data?.length === 0 && <p className={supportingText}>登録済みの接続アプリがありません。</p>}
    </div>
  </Card>;
}

type OverviewViewer = { label: string; avatarUrl: string | null; canManage: boolean };

function TeamOverview({ label, avatarUrl, canManage }: OverviewViewer) {
  const navigate = useNavigate();
  const invite = { section: "members", invite: true } as const;
  return <Card padding={5} className={panel + " h-full"}>
    <div className="flex flex-col items-start gap-4">
      <div className="flex items-center">
        <AccountAvatar label={label} avatarUrl={avatarUrl} size={40} />
        {canManage && <Link to="/" search={invite} aria-label="メンバーを招待"
          className="-ml-2 grid size-10 place-items-center rounded-full border border-dashed border-(--color-border-control) bg-(--color-background-surface) text-(--color-text-secondary) shadow-md ring-2 ring-(--color-background-surface) hover:border-(--color-text-secondary) hover:text-(--color-text-primary)">
          <Plus size={16} aria-hidden="true" />
        </Link>}
      </div>
      <div className="space-y-3">
        <Heading level={2} className="text-base font-semibold">{canManage ? "チームに招待" : "チームメンバー"}</Heading>
        <p className={supportingText}>{canManage
          ? "チームメンバーを招待して、ユーザーやアプリケーション、認証設定を一緒に管理できます。"
          : "管理画面にアクセスできるメンバーと権限を確認できます。"}</p>
      </div>
      <Button label={canManage ? "メンバーを招待" : "メンバーを表示"}
        onClick={() => void navigate({ to: "/", search: canManage ? invite : { section: "members" } })} />
    </div>
  </Card>;
}

function connectionLabel(enabled: boolean | undefined) {
  if (enabled === undefined) return "—";
  return enabled ? "設定済み" : "未設定";
}

function OverviewMetrics() {
  const metrics = useQuery({
    queryKey: ["admin-settings", "overview"],
    queryFn: () => environmentApi<OverviewSummary>("/overview"),
    retry: false,
  });
  const connections = useEnterpriseConnections();
  const summary = metrics.data;
  const items = [
    { title: "登録ユーザー", icon: UsersRound, pending: metrics.isPending, value: summary ? number.format(summary.accounts) : "—",
      detail: summary ? `アプリログイン ${number.format(summary.signInsLast7Days)}件（過去7日間）` : "登録アカウント",
      search: { section: "users" } },
    { title: "シングルサインオン", icon: ShieldCheck, pending: connections.isPending, value: connectionLabel(connections.data?.saml.enabled),
      detail: "SAMLの接続設定", search: { section: "organizations" } },
    { title: "ディレクトリ同期", icon: Network, pending: connections.isPending, value: connectionLabel(connections.data?.scim.enabled),
      detail: "SCIMの接続設定", search: { section: "organizations" } },
    { title: "監査ログ", icon: List, pending: metrics.isPending, value: summary ? number.format(summary.auditEventsLast7Days) : "—",
      detail: "過去7日間のイベント", search: { section: "audit" } },
  ] as const;

  return <section aria-labelledby="overview-metrics" className="space-y-3">
    <Heading level={2} id="overview-metrics" className="text-base font-semibold">環境の状況</Heading>
    {metrics.error && <Banner status="error" role="alert" title="ユーザーと監査ログの集計を取得できませんでした。" />}
    {connections.error && <Banner status="error" role="alert" title="SAMLとSCIMの設定状態を取得できませんでした。" />}
    <ul className="grid grid-cols-1 gap-3 min-[375px]:grid-cols-2 xl:grid-cols-4">
      {items.map(({ title, icon: Icon, pending, value, detail, search }) => <li key={title} className="min-w-0">
        <Link to="/" search={search} className="group block h-full min-w-0 rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-text-accent)">
          <Card className={panel + " h-full transition-colors group-hover:bg-(--color-overlay-hover)"}>
            <div className="flex h-full flex-col gap-3">
              <div className="flex min-w-0 items-start justify-between gap-2">
                <span className="inline-flex min-w-0 items-start gap-2 text-sm font-medium">
                  <Icon size={16} aria-hidden="true" className="mt-0.5 shrink-0 text-(--color-text-secondary)" />
                  <span className="wrap-anywhere">{title}</span>
                </span>
                <ArrowUpRight size={14} aria-hidden="true" className="hidden shrink-0 text-(--color-text-secondary) sm:block" />
              </div>
              {pending ? <Skeleton width="55%" height={28} /> : <span className="text-2xl leading-tight font-semibold tabular-nums">{value}</span>}
              <span className="mt-auto text-xs leading-relaxed text-(--color-text-secondary)">{detail}</span>
            </div>
          </Card>
        </Link>
      </li>)}
    </ul>
  </section>;
}

export function WorkspaceOverview(viewer: OverviewViewer) {
  const links = overviewLinks.filter(link => canViewSection(link.section, viewer.canManage));
  const workspace = useWorkspace();

  return <section aria-labelledby="overview-heading" className="space-y-6">
    <Heading level={1} id="overview-heading" className="text-[1.75rem] leading-tight font-semibold tracking-tight">概要</Heading>
    {workspace.error && <Banner status="error" role="alert" title={workspace.error.message} />}
    <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      {workspace.isPending ? <>
        <Skeleton width="100%" height={230} />
        <Skeleton width="100%" height={230} />
      </> : <>
        <DashboardEnvironment issuer={workspace.data?.currentIssuer} canManage={viewer.canManage} />
        <TeamOverview {...viewer} />
      </>}
    </div>
    <OverviewMetrics />
    <section aria-labelledby="overview-quick-links" className="space-y-3">
      <Heading level={2} id="overview-quick-links" className="text-base font-semibold">その他の設定</Heading>
      <ul className={`grid gap-3 sm:grid-cols-2 ${links.length === 3 ? "xl:grid-cols-3" : ""}`}>
        {links.map(({ section, title, detail, icon: Icon }) => <li key={section} className="min-w-0">
          <Link to="/" search={{ section }} className={panel + " flex h-full items-center gap-3 rounded-lg px-4 py-3 hover:bg-(--color-overlay-hover)"}>
            <Icon aria-hidden="true" size={16} className="shrink-0" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium">{title}</span>
              <span className="block text-xs leading-relaxed text-(--color-text-secondary)">{detail}</span>
            </span>
            <ChevronRight aria-hidden="true" size={15} className="shrink-0 text-(--color-text-secondary)" />
          </Link>
        </li>)}
      </ul>
    </section>
  </section>;
}
