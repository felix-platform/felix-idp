import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { ScopedKeys } from "./scoped-api-keys";
import { SessionSettings } from "./application-sessions";
import { RedirectSettings } from "./application-redirects";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { AppWindow, ChevronRight } from "lucide-react";
import { useState, type FormEvent } from "react";
import { environmentApi } from "./admin-api";
import { adminListTable } from "./admin-list-table";
import { ClientAccessDialog, accessLabels, type ClientAccess } from "./client-access";
import { PreviousEnvironmentCredentials } from "./environment-api-keys";
import { FormTextInput } from "./form-text-input";
import { ListError, ListPagination, ListSearch, SortHeader, useListSort } from "./list-controls";
import { ListTimestamp } from "./list-timestamp";
import { LoadingRows } from "./loading";
import { useListPosition } from "./list-position";
import { useUpdateFilters } from "./list-filter";
import { DateFilter, matchesDate, readCreated, writeCreated } from "./resource-date";
import { CopyValue, DetailCard, DetailHeader, DialogActions, DotStatus, Fields, ListHeader, ResourceDialog, ResourceEmpty, ResourceSection, ResourceTabs } from "./resource-ui";

export const clientsKey = ["admin-settings", "clients"];
export type Client = ClientAccess & { createdAt: string | null; draft: boolean; initiateLoginUrl: string | null;
  signUpUrl: string | null; invitationUrl: string | null; passwordResetUrl: string | null; signOutRedirectUris: string[];
  allowedOrigins: string[]; maxSessionSeconds: number; idleTimeoutSeconds: number | null; accessTokenSeconds: number | null; id: string; name: string; redirectUris: string[]; environmentReadAccess: boolean };
type ClientAction = { type: "create" } | { type: "delete" | "rename" | "rotate" | "environment-access"; client: Client };
const clientCollator = new Intl.Collator("ja", { numeric: true });
const clientTabs = { details: "詳細", redirects: "リダイレクト", sessions: "セッション", credentials: "APIキー" };
const clientActionTitles = {
  create: "アプリケーションを作成",
  delete: "下書きを削除",
  rename: "アプリケーション名を編集",
  rotate: "シークレット再発行",
  "environment-access": "環境APIのアクセス設定",
};
const clientActionDescriptions = {
  create: "同じ環境のユーザーと組織を共有します。作成後にリダイレクトURLを設定できます。",
  delete: "この操作は取り消せません。確認のためアプリケーション名を入力してください。",
  rename: "管理画面で表示する名前を変更します。",
  rotate: "切り替え期間中に接続アプリのAIQUIS_IDP_CLIENT_SECRETを更新してください。",
  "environment-access": "許可すると、このアプリはOAuth 2.0のアクセストークンで、選択中の環境のユーザー一覧とアプリ一覧を読み取れます。",
};
export function useApplications(enabled = true) {
  return useQuery({ queryKey: clientsKey, queryFn: () => environmentApi<Client[]>("/clients"), enabled, retry: false });
}

export function ClientSettings({ canManage }: { canManage: boolean }) {
  const { client: selectedClientId, tab, created } = useSearch({ from: "/" });
  const query = useQueryClient();
  const navigate = useNavigate();
  const range = readCreated(created);
  const update = useUpdateFilters();
  const [name, setName] = useState("");
  const [overlap, setOverlap] = useState(true);
  const [action, setAction] = useState<ClientAction | null>(null);
  const [issued, setIssued] = useState<{ secret: string; clientId?: string } | null>(null);
  const secret = issued?.secret;
  const toast = useToast();
  const { text: search, setText: setSearch, page, setPage } = useListPosition("applications", [created], !selectedClientId);
  const sort = useListSort({ initialOrder: "asc", onChange: () => setPage(1) });
  const sortKey = sort.field === "name" ? "name" : "createdAt";
  const [editingAccess, setEditingAccess] = useState<string>();
  const clients = useApplications();
  const save = useMutation({
    gcTime: 0,
    async mutationFn({ target, values }: { target: ClientAction; values: FormData }) {
      if (target.type === "rotate") {
        const result = await environmentApi<{ secret: string }>(`/clients/${encodeURIComponent(target.client.id)}/secret`, "POST", { overlap: values.get("overlap") === "on" });
        return { ...result, clientId: target.client.id };
      }
      if (target.type === "environment-access") {
        await environmentApi(`/clients/${encodeURIComponent(target.client.id)}`, "PATCH", {
          environmentReadAccess: !target.client.environmentReadAccess,
        });
        return null;
      }
      const name = String(values.get("name") ?? "").trim();
      if (target.type === "delete") {
        await environmentApi(`/clients/${encodeURIComponent(target.client.id)}/delete`, "POST", { name });
        return null;
      }
      if (target.type === "create") {
        const { clientId } = await environmentApi<{ clientId: string }>("/clients", "POST", { name });
        return { clientId, secret: undefined };
      }
      await environmentApi(`/clients/${encodeURIComponent(target.client.id)}`, "PATCH", { name });
      return null;
    },
    async onSuccess(result, { target }) {
      if (result?.secret) setIssued({ clientId: result.clientId, secret: result.secret });
      else {
        const created = target.type === "create" && result;
        toast({ body: created ? "アプリケーションを作成しました。" : target.type === "delete" ? "下書きを削除しました。" : "アプリ設定を保存しました。" });
        setAction(null);
        if (target.type === "delete") void navigate({ to: "/", search: { section: "applications" } });
      }
      void query.invalidateQueries({ queryKey: ["admin-audit"] });
      await query.invalidateQueries({ queryKey: clientsKey });
      if (target.type === "create" && result) {
        setSearch("");
        void navigate({ to: "/", search: { section: "applications", client: result.clientId, created: undefined } });
      }
    },
  });

  function close() {
    if (save.isPending) return;
    setIssued(null);
    setAction(null);
    save.reset();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action && targetMatches && !invalid && !save.isPending) save.mutate({ target: action, values: new FormData(event.currentTarget) });
  }

  function openAction(target: ClientAction) {
    save.reset();
    setName(target.type === "rename" ? target.client.name : "");
    setOverlap(true);
    setAction(target);
  }

  const client = action && action.type !== "create" ? action.client : null;
  const targetMatches = canManage && (action?.type === "create" ? !selectedClientId
    : !!client && client.id === selectedClientId && clients.data?.some(entry => entry.id === client.id));
  const invalid = action?.type === "delete" ? name !== action.client.name
    : action?.type === "create" || action?.type === "rename" ? !name.trim() || name.trim() === client?.name : false;
  if (clients.isPending && selectedClientId) return <LoadingRows count={3} />;
  const selected = clients.data?.find(entry => entry.id === selectedClientId);
  const defaultClient = clients.data?.find(entry => !entry.draft);
  const appTab = tab && Object.hasOwn(clientTabs, tab) ? tab : "details";
  const SettingsPanel = appTab === "sessions" ? SessionSettings : RedirectSettings;
  const searchTerm = search.trim().toLowerCase();
  const visibleClients = clients.data
    ?.filter(entry => matchesDate(entry.createdAt, range) && [entry.name, entry.id].some(value => value.toLowerCase().includes(searchTerm)))
    .sort((first, second) => {
      // Keep the server's default-first order until the user sorts the table.
      if (sortKey === "createdAt" && sort.order === "asc") return 0;
      if (sortKey === "createdAt" && (!first.createdAt || !second.createdAt)) return Number(!first.createdAt) - Number(!second.createdAt);
      const result = clientCollator.compare(first[sortKey] ?? "", second[sortKey] ?? "");
      return (sort.order === "asc" ? result : -result) || clientCollator.compare(first.id, second.id);
    });
  const currentPage = Math.max(1, Math.min(page, Math.ceil((visibleClients?.length ?? 0) / 20)));
  return (
    <section aria-label="アプリケーション">
      {selected ? <>
        <DetailHeader name={selected.name} id={selected.id} idLabel="クライアントID" parent="アプリケーション"
          back={{ section: "applications" }}
          actions={!canManage && <div className="flex items-center gap-2 text-sm text-(--color-text-secondary)">
            <Badge variant="neutral" label="閲覧のみ" />
            <span>編集には管理者権限が必要です。</span>
          </div>} />
        <ResourceTabs label="アプリケーション設定" current={appTab} tabs={canManage ? clientTabs : { ...clientTabs, credentials: "認証情報" }}
          destination={key => ({ section: "applications", client: selected.id, tab: key })} />
        {clients.isError && <ListError query={clients} title="アプリケーションを読み込めませんでした。" />}
        <div className="resource-stack">
          {appTab === "details" && <>
            <DetailCard title="アプリケーションの詳細" action={canManage && <Button size="sm" variant="secondary" label="名前を編集"
              onClick={() => openAction({ type: "rename", client: selected })} />}>
              <Fields values={{ 名前: selected.name, 作成日: selected.createdAt && <ListTimestamp format="inline" value={selected.createdAt} /> }} />
            </DetailCard>
            {selected.draft && canManage && <DetailCard title="リダイレクトURL" action={<Link to="/" className="underline"
              search={{ section: "applications", client: selected.id, tab: "redirects" }}>リダイレクトを設定</Link>}>
              <p>サインインを開始するには、認証後にアプリへ戻るURLを登録してください。</p>
            </DetailCard>}
            <DetailCard title="アクセス制御" action={canManage && <Button size="sm" variant="secondary" label="アクセス制御を編集"
              onClick={() => setEditingAccess(selected.id)} />}>
              <Fields values={{ サインインできるユーザー: accessLabels[selected.accessMode] +
                (selected.accessMode === "all" ? "" : `（${selected.allowedOrganizations.length}組織）`) }} />
              {editingAccess === selected.id && <ClientAccessDialog client={selected} onClose={() => setEditingAccess(undefined)}
                onSave={() => {
                  setEditingAccess(undefined);
                  toast({ body: "アクセス制御を更新しました。" });
                  void query.invalidateQueries({ queryKey: clientsKey });
                  void query.invalidateQueries({ queryKey: ["admin-audit"] });
                }} />}
            </DetailCard>
            {selected.draft && canManage && <ResourceSection title="危険な操作"><DetailCard title="下書きを削除" danger action={<Button size="sm" variant="destructive"
              label="下書きを削除" onClick={() => openAction({ type: "delete", client: selected })} />}>
              <p>リダイレクトURLをまだ登録していないアプリケーションを削除できます。</p>
            </DetailCard></ResourceSection>}
          </>}
          {(appTab === "sessions" || appTab === "redirects") && <SettingsPanel
            key={selected.id} client={selected} canManage={canManage} onSaved={() => {
              void query.invalidateQueries({ queryKey: ["admin-audit"] });
              return query.invalidateQueries({ queryKey: clientsKey });
            }} />}
          {appTab === "credentials" && <>
            <ScopedKeys owner={{ client: selected }} canManage={canManage} />
            <DetailCard title="アプリケーションの認証情報" action={canManage && <Button size="sm" variant="secondary"
              label="シークレットを再発行" onClick={() => openAction({ type: "rotate", client: selected })} />}>
              <Fields values={{ クライアントID: <CopyValue value={selected.id} label="クライアントID" />, シークレット: "発行済み" }} />
              <p>{canManage ? "シークレットを含む環境変数" : "シークレットが空欄のテンプレート"}は<Link to="/" search={{ section: "overview", client: selected.id }} className="underline">概要</Link>からコピーできます。</p>
            </DetailCard>
            <DetailCard title="環境APIの読み取り" action={canManage && !selected.draft &&
              <Button size="sm" variant="secondary" label="アクセスを変更" onClick={() => openAction({ type: "environment-access", client: selected })} />}>
              <Fields values={{ 状態: <DotStatus active={selected.environmentReadAccess} label={selected.environmentReadAccess ? "許可済み" : "未許可"} /> }} />
              <p>ユーザー、所属ロール、組織、アプリの一覧を取得できます。</p>
            </DetailCard>
          </>}
        </div>
      </> : <>
        <ListHeader title="アプリケーション" description="同じ環境のアプリケーションは、ユーザーと組織を共有します。"
          action={canManage && <Button className="resource-primary" size="sm" variant="primary" label="アプリケーションを作成"
            aria-haspopup="dialog" onClick={() => openAction({ type: "create" })} />} />
        {selectedClientId && clients.isSuccess && <Banner status="error" role="alert" title="指定されたアプリが見つかりません。" />}
        <div className="resource-toolbar">
          <ListSearch label="名前・クライアントIDで検索" value={search} onChange={text => { setSearch(text); setPage(1); }} />
          <DateFilter range={range} onChange={value => update({ created: writeCreated(value) })} />
          {(range || search) && <Button variant="ghost" size="sm" label="クリア" onClick={() => { update({ created: undefined }); setSearch(""); }} />}
        </div>
        {clients.isError && <ListError query={clients} title="アプリケーションを読み込めませんでした。" />}
        {clients.isPending && <LoadingRows />}
        {clients.data && (visibleClients?.length ? <Card padding={0} className="resource-table application-table">
          <Table aria-label="アプリケーション一覧" className={adminListTable}>
            <TableHeader><TableRow>
              <SortHeader sort={sort} field="name" label="名前" className="w-[36%] xl:w-[43.75%]" />
              <TableHeaderCell scope="col">クライアントID</TableHeaderCell>
              <SortHeader sort={sort} field="createdAt" label="作成日" className="w-32 xl:w-[18.75%]" />
              <TableHeaderCell scope="col" className="w-10 xl:w-[6.25%]"><span className="sr-only">詳細</span></TableHeaderCell>
            </TableRow></TableHeader>
            <TableBody>{visibleClients.slice((currentPage - 1) * 20, currentPage * 20).map(entry => <TableRow key={entry.id}>
              <TableCell className="wrap-anywhere font-medium">
                <Link to="/" search={{ section: "applications", client: entry.id }} className="resource-row-link">{entry.name}</Link>
                {entry === defaultClient && <Badge className="ml-2" variant="neutral" label="既定" />}
                {entry.draft && <span className="ml-2 text-xs text-(--color-text-secondary)">下書き</span>}
              </TableCell>
              <TableCell><CopyValue value={entry.id} label="クライアントID" /></TableCell>
              <TableCell>{entry.createdAt ? <ListTimestamp format="date" value={entry.createdAt} /> : "—"}</TableCell>
              <TableCell><ChevronRight className="resource-chevron" size={16} aria-hidden="true" /></TableCell>
            </TableRow>)}</TableBody>
          </Table>
        </Card> : <Card padding={0} className="resource-table"><ResourceEmpty icon={AppWindow} title={searchTerm || range ? "一致するアプリケーションはありません。" : "登録済みのアプリケーションはありません。"} /></Card>)}
        <ListPagination page={currentPage} hasMore={currentPage * 20 < (visibleClients?.length ?? 0)} onPageChange={setPage} />
        {canManage && <PreviousEnvironmentCredentials />}
      </>}

      {action && targetMatches && <ResourceDialog
        open
        title={secret ? "発行した認証情報" : clientActionTitles[action.type]}
        width={540}
        onClose={close}
        showClose={!secret && !save.isPending}
        description={
          secret
            ? "この画面で一度だけ表示します。接続アプリの設定に保存してください。"
            : action.type === "rename" ? `「${action.client.name}」の表示名を変更します。` : clientActionDescriptions[action.type]
        }
      >
        {secret ? (
          <>
            <div className="space-y-3">
              {issued?.clientId && <FormTextInput label="CLIENT_ID" value={issued.clientId} isReadOnly containerClassName="w-full font-mono" />}
              <FormTextInput
                label="CLIENT_SECRET"
                value={secret}
                isReadOnly
                autoComplete="off"
                containerClassName="w-full font-mono"
                onFocus={(event) => {
                  if (event.currentTarget instanceof HTMLInputElement) event.currentTarget.select();
                }}
              />
            </div>
            <div className="idp-dialog-actions">
              <Button onClick={close} variant="primary" label="閉じる" />
            </div>
          </>
        ) : (
          <form onSubmit={submit}>
            <div className="space-y-3">
              {action.type === "rotate" && <CheckboxInput htmlName="overlap" value={overlap} onChange={setOverlap}
                label="旧シークレットも24時間有効にする（オフで旧シークレットをすべて即時失効）" />}
              {action.type === "delete" && <FormTextInput label={`アプリケーション名（${client?.name}）`} htmlName="name"
                value={name} onChange={setName} required />}
              {(action.type === "create" || action.type === "rename") && (
                <FormTextInput
                  label="アプリケーション名"
                  placeholder="アプリケーション名を入力"
                  description="管理画面でアプリケーションを識別する名前です。"
                  isDisabled={save.isPending}
                  htmlName="name"
                  required
                  maxLength={100}
                  value={name} onChange={setName}
                />
              )}
              {save.error && <Banner status="error" role="alert" title={save.error.message} />}
            </div>
            <DialogActions onClose={close} pending={save.isPending} danger={action.type === "delete"}
              disabled={invalid}
              submit={action.type === "delete" ? "削除する" : action.type === "create" ? "アプリケーションを作成" :
                action.type === "rotate" ? "再発行する" : action.type === "environment-access"
                ? client?.environmentReadAccess ? "アクセスを無効にする" : "アクセスを許可する" : "変更を保存"} />
          </form>
        )}
      </ResourceDialog>}
    </section>
  );
}
