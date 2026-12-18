import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { DropdownMenu, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Selector } from "@astryxdesign/core/Selector";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ellipsis, KeyRound } from "lucide-react";
import { useRef, useState } from "react";
import type { Account } from "./account-directory";
import { environmentApi } from "./admin-api";
import { adminListTable } from "./admin-list-table";
import type { Client } from "./applications";
import { FormTextInput } from "./form-text-input";
import { CreateButton, ListError, ListPagination, ListSearch } from "./list-controls";
import { ListTimestamp } from "./list-timestamp";
import { LoadingRows } from "./loading";
import { PermissionInput, readPermissions } from "./permission-input";
import { CopyValue, DialogActions, ResourceDialog, ResourceEmpty, ResourceSection } from "./resource-ui";

type Owner = { client: Client } | { organizationId: string } | { account: Account };
type ApiKey = {
  id: string; name: string; suffix: string; organizationId: string | null; createdBy: string;
  createdAt: string; lastUsedAt: string | null; expiresAt: string | null; revokedAt: string | null;
  permissions: string[];
};
const filters = [{ value: "active", label: "有効" }, { value: "expired", label: "期限切れ" }, { value: "revoked", label: "失効済み" }];
const validDays = [{ value: "7", label: "7日" }, { value: "30", label: "30日" }, { value: "90", label: "90日" },
  { value: "365", label: "1年" }, { value: "", label: "無期限" }];
const applicationScopes: Record<string, string> = {
  "keys:validate": "APIキーの検証", "users:read": "ユーザーの読み取り",
  "organizations:read": "組織の読み取り", "applications:read": "アプリケーションの読み取り",
};

function scope(owner: Owner): Record<string, string> {
  if ("client" in owner) return { clientId: owner.client.id };
  if ("account" in owner) return { subject: owner.account.id };
  return { organizationId: owner.organizationId };
}
function memberships(owner: Owner) {
  return "account" in owner && !owner.account.disabledAt ? owner.account.organizations.filter(org => org.active && org.canUseKey) : [];
}
const queryRoot = ["scoped-keys"];

export function ScopedKeys({ owner, canManage }: { owner: Owner; canManage: boolean }) {
  if (!canManage) return null;
  const identity = new URLSearchParams(scope(owner)).toString();
  return <KeyList key={identity} identity={identity} owner={owner} />;
}

function KeyList({ identity, owner }: { identity: string; owner: Owner }) {
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ApiKey>();
  const [filter, setFilter] = useState("active");
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: [...queryRoot, identity], queryFn: () => environmentApi<ApiKey[]>("/keys?" + identity) });
  const rows = (query.data ?? []).filter(item =>
    [item.name, item.suffix, item.id].some(part => part.toLowerCase().includes(term)) &&
    filter === (item.revokedAt ? "revoked"
    : item.expiresAt && Date.parse(item.expiresAt) <= Date.now() ? "expired" : "active"));
  const current = Math.max(1, Math.min(page, Math.ceil(rows.length / 20)));
  const notice = "client" in owner && owner.client.draft ? "発行するには先にリダイレクトURLを設定してください。"
    : "account" in owner && !memberships(owner).length ? "発行には、有効なアカウントと組織のSSOポリシーを満たす有効な所属が必要です。" : "";
  function select(value: string) { setPage(1); setFilter(value); }
  return <ResourceSection title="APIキー" action={<>
    <ListSearch label="キー名・末尾・IDで検索" value={search} onChange={value => { setPage(1); setSearch(value); }} />
    <div className="w-32"><Selector label="キーの状態" isLabelHidden value={filter} options={filters} onChange={select} /></div>
    {!notice && <CreateButton label="APIキーを作成" onClick={() => setCreating(true)} />}
  </>}>
    {notice && <p className="mb-4 text-sm text-(--color-text-secondary)">{notice}</p>}
    {query.isError ? <ListError query={query} title="APIキーを読み込めませんでした。" />
      : query.isPending ? <LoadingRows count={3} />
      : !rows.length ? <ResourceEmpty icon={KeyRound} title="該当するAPIキーはありません" />
      : <Card padding={0} className="resource-table key-table">
        <Table className={adminListTable} aria-label="APIキー一覧">
          <TableHeader><TableRow>
            <TableHeaderCell>名前</TableHeaderCell>
            <TableHeaderCell className="w-28">APIキー</TableHeaderCell>
            <TableHeaderCell>作成者</TableHeaderCell>
            <TableHeaderCell className="w-32">作成日</TableHeaderCell>
            <TableHeaderCell className="w-32">最終使用日</TableHeaderCell>
            <TableHeaderCell className="w-32">{filter === "revoked" ? "失効日" : "有効期限"}</TableHeaderCell>
            {filter === "active" && <TableHeaderCell className="w-14"><span className="sr-only">操作</span></TableHeaderCell>}
          </TableRow></TableHeader>
          <TableBody>{rows.slice((current - 1) * 20, current * 20).map(item => {
            const date = item.revokedAt ?? item.expiresAt;
            const organization = "account" in owner && owner.account.organizations.find(org => org.id === item.organizationId);
            return <TableRow key={item.id}>
              <TableCell><div className="break-all font-medium">{item.name}</div>
                {organization && <div className="break-all text-xs">{organization.name}</div>}
                {item.permissions.length > 0 && <div className="break-all text-xs text-(--color-text-secondary)">{item.permissions.join(", ")}</div>}
              </TableCell>
              <TableCell><code>…{item.suffix}</code></TableCell>
              <TableCell><span className="break-all">{item.createdBy}</span></TableCell>
              <TableCell><ListTimestamp value={item.createdAt} /></TableCell>
              <TableCell>{item.lastUsedAt ? <ListTimestamp value={item.lastUsedAt} /> : "未使用"}</TableCell>
              <TableCell>{date ? <ListTimestamp value={date} /> : "無期限"}</TableCell>
              {filter === "active" && <TableCell><DropdownMenu presentation="popover" alignment="end"
                renderTrigger={props => <IconButton {...props} size="sm" variant="ghost" icon={<Ellipsis size={16} />} label={item.name + "の操作"} />}>
                <DropdownMenuItem label="キーを失効" onClick={() => setRevoking(item)} />
              </DropdownMenu></TableCell>}
            </TableRow>;
          })}</TableBody>
        </Table>
      </Card>}
    <ListPagination page={current} hasMore={current * 20 < rows.length} onPageChange={setPage} />
    {creating && <CreateKeyDialog owner={owner} close={() => setCreating(false)} done={() => select("active")} />}
    {revoking && <RevokeKeyDialog item={revoking} close={() => setRevoking(undefined)} />}
  </ResourceSection>;
}

function useRefreshKeys() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: queryRoot });
    void client.invalidateQueries({ queryKey: ["admin-audit"] });
  };
}

function RevokeKeyDialog({ item, close }: { item: ApiKey; close: () => void }) {
  const toast = useToast();
  const refresh = useRefreshKeys();
  const revoke = useMutation({
    mutationFn: () => environmentApi("/keys/" + encodeURIComponent(item.id), "DELETE"),
    onSuccess() {
      refresh();
      close();
      toast({ body: "APIキーを失効しました。" });
    },
  });
  function dismiss() { if (!revoke.isPending) close(); }
  return <ResourceDialog open width={460} title="APIキーを失効" onClose={dismiss} showClose={!revoke.isPending}
    description={`「${item.name}」（…${item.suffix}）はすぐに使用できなくなります。元に戻すことはできません。`}>
    <form onSubmit={event => { event.preventDefault(); if (!revoke.isPending) revoke.mutate(); }}>
      {revoke.error && <Banner role="alert" status="error" title={revoke.error.message} />}
      <DialogActions submit="失効する" danger onClose={dismiss} pending={revoke.isPending} />
    </form>
  </ResourceDialog>;
}

function CreateKeyDialog({ owner, close, done }: { owner: Owner; close: () => void; done: () => void }) {
  const refresh = useRefreshKeys();
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [days, setDays] = useState("90");
  const [permissionText, setPermissionText] = useState("");
  const organizations = memberships(owner);
  const [organizationId, setOrganizationId] = useState(organizations[0]?.id);
  const app = "client" in owner ? owner.client : null;
  const [scopes, setScopes] = useState<string[]>(app ? ["keys:validate"] : []);
  const [issued, setIssued] = useState("");
  const organization = organizations.find(org => org.id === organizationId);
  const available = app ? Object.keys(applicationScopes) : organization?.permissions ?? [];
  const permissions = "organizationId" in owner ? readPermissions(permissionText) : scopes;
  const invalid = !name.trim() || !permissions || (!!app && !permissions.length)
    || ("account" in owner && !organization);
  const create = useMutation({
    gcTime: 0,
    mutationFn: async () => {
      const result = await environmentApi<{ value: string }>("/keys", "POST", {
        ...scope(owner), ...("account" in owner && { organizationId }), name, permissions, days: days ? Number(days) : null,
      });
      setIssued(result.value);
    },
    onSuccess() { refresh(); done(); },
  });
  function dismiss() { if (!create.isPending) close(); }
  if (issued) return <ResourceDialog key="issued" open title="APIキーを作成しました" width={540} onClose={close}
    description="このキーを確認できるのは今回だけです。コピーして安全な場所に保管してください。">
    <div className="rounded-md border border-(--color-border) p-3"><CopyValue value={issued} label="APIキー" wrap /></div>
    <div className="idp-dialog-actions"><Button size="sm" variant="primary" className="resource-primary" label="完了" onClick={close} /></div>
  </ResourceDialog>;
  return <ResourceDialog open width={540} title="APIキーを作成" onClose={dismiss} firstField={input} showClose={!create.isPending}>
    <form onSubmit={event => { event.preventDefault(); if (!invalid && !create.isPending) create.mutate(); }}>
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
        <FormTextInput ref={input} required label="名前" value={name} maxLength={100} onChange={setName} isDisabled={create.isPending} />
        {"account" in owner && <Selector label="組織" value={organizationId} options={organizations.map(org => ({ label: org.name, value: org.id }))}
          onChange={id => { setOrganizationId(id); setScopes([]); }} isDisabled={create.isPending} />}
        <Selector label="有効期限" options={validDays} value={days} onChange={setDays} isDisabled={create.isPending} />
        {"organizationId" in owner ? <PermissionInput value={permissionText} onChange={setPermissionText} /> :
          <fieldset className="grid min-w-0 gap-2">
            <legend className="mb-2 text-sm font-medium">権限</legend>
            {available.map(permission => <CheckboxInput key={permission}
              label={app ? applicationScopes[permission] : permission}
              isDisabled={create.isPending || (!!app && !app.environmentReadAccess && permission !== "keys:validate")}
              value={scopes.includes(permission)} onChange={checked => setScopes(current =>
                checked ? [...current, permission] : current.filter(p => p !== permission))} />)}
            {app && !app.environmentReadAccess && <p className="text-sm text-(--color-text-secondary)">読み取り権限は「環境APIの読み取り」を許可すると選択できます。</p>}
            {!app && !available.length && <p className="text-sm text-(--color-text-secondary)">このロールに追加の権限はありません。ユーザーと所属の確認に使えます。</p>}
          </fieldset>}
        {create.error && <Banner status="error" role="alert" title={create.error.message} />}
      </div>
      <DialogActions onClose={dismiss} submit="APIキーを作成" pending={create.isPending} disabled={invalid} />
    </form>
  </ResourceDialog>;
}
