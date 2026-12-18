import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { DropdownMenu, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch } from "@tanstack/react-router";
import { Building2, Check, ChevronRight, Contact, Download, Ellipsis, UserRound, Plus, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { AccountAvatar } from "./account-avatar";
import { maxMembershipBatch } from "../../api/src/domain/organization-membership";
import { FormTextInput } from "./form-text-input";
import { useListPosition } from "./list-position";
import { MembershipDialog, roleName as getRoleName, roleLabels } from "./organization-roles";
import { environmentApi } from "./admin-api";
import { adminListTable } from "./admin-list-table";
import { downloadCsv } from "./download-csv";
import { ListError, ListPagination, ListSearch, SortHeader, useListSort } from "./list-controls";
import { ListFilter, MoreFilters, useUpdateFilters, type Filter } from "./list-filter";
import { ListTimestamp } from "./list-timestamp";
import { LoadingRows } from "./loading";
import { organizationsKey, type Organization, type OrganizationRef } from "./organization-options";
import { DialogActions, DotStatus, ResourceDialog, ResourceEmpty, useResourceLink } from "./resource-ui";

export type Account = {
  id: string;
  avatarUrl: string | null;
  email: string | null;
  name: string | null;
  provider: "password" | "microsoft" | "google" | "saml";
  disabledAt: string | null;
  directoryManaged: boolean;
  organizations: OrganizationRef[];
  signInCount: number;
  lastSignInAt: string | null;
  createdAt: string | null;
};
export type UserSession = {
  createdAt: string | null; expiresAt: string; active: boolean; methods: string[]; clients: string[];
  organizationId: string | null; organizationName: string | null; ipAddress?: string | null; userAgent?: string | null;
};
export type AccountDetail = Account & {
  firstName?: string; lastName?: string; externalId?: string; metadata?: Record<string, string>;
  hasPasskey: boolean; hasTotp: boolean; hasPassword: boolean;
};
export type AccountPage<T = Account> = { sessions: UserSession[]; hasMoreSessions: boolean; accounts: T[]; hasMore: boolean };

export const accountsKey = ["admin-accounts"];
const accountStatuses = { "": "すべての状態", active: "有効", disabled: "無効" };
export const providerLabels = { password: "メール", microsoft: "Microsoft", google: "Google", saml: "SSO" };
export function accountLabel(account: Account) {
  return account.email || account.name || account.id;
}

export function accountIdentity(account: Account) {
  return accountLabel(account) + "（" + providerLabels[account.provider] + "）";
}

type MembershipChange = { kind: "add" } | { kind: "remove" | "role" | "enable" | "disable"; account: Account; role: string };

function useSearchTerm() {
  const [draft, setDraft] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(draft.trim()), 200);
    return () => clearTimeout(timer);
  }, [draft]);
  return { draft, term, setDraft };
}

function UserLabel({ account }: { account: Account }) {
  return <span className="flex min-w-0 items-center gap-2">
    <AccountAvatar label={account.name || accountLabel(account)} avatarUrl={account.avatarUrl} size={24} />
    <span className="min-w-0">
      <span className="flex items-center gap-1.5">
        <span className="truncate font-medium">{account.name || accountLabel(account)}</span>
        <span className="shrink-0 text-xs text-(--color-text-secondary)">{providerLabels[account.provider]}</span>
      </span>
      {account.name && account.email && <span className="block truncate text-xs text-(--color-text-secondary)">{account.email}</span>}
    </span>
  </span>;
}

function AddUsersDialog({ org, close, onSave }: { org: OrganizationRef; close: () => void; onSave: () => void }) {
  const { draft, term, setDraft } = useSearchTerm();
  const input = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState<Account[]>([]);
  const [page, setPage] = useState(1);
  const results = useQuery({
    queryKey: [...accountsKey, "member-options", org.id, term, page],
    queryFn: () => environmentApi<AccountPage>("/accounts?" + new URLSearchParams({
      q: term, page: String(page), status: "active", excludeOrganization: org.id,
    })),
    retry: false,
  });
  const save = useMutation({
    mutationFn: () => environmentApi(`/organizations/${org.id}/membership`, "POST",
      { subjects: selected.map(user => user.id), member: true }),
    onSuccess: onSave,
  });
  const full = selected.length >= maxMembershipBatch;
  function toggle(user: Account) {
    if (save.isPending) return;
    setSelected(users => users.some(item => item.id === user.id) ? users.filter(item => item.id !== user.id)
      : users.length < maxMembershipBatch ? [...users, user] : users);
  }
  function dismiss() { if (!save.isPending) close(); }
  return <ResourceDialog open title="組織にユーザーを追加" width={680} firstField={input}
    description={`「${org.name}」に追加するユーザーを選択してください。`} onClose={dismiss} showClose={!save.isPending}>
    <form onSubmit={event => {
      event.preventDefault();
      if (selected.length && !save.isPending) save.mutate();
    }}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
        <FormTextInput ref={input} type="search" startIcon="search" label="ユーザーを検索" isLabelHidden
          placeholder="名前・メールアドレスで検索" maxLength={254} value={draft} isDisabled={save.isPending}
          onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }}
          onChange={value => { setDraft(value); setPage(1); }} />
        {selected.length > 0 && <div className="flex max-h-24 flex-wrap gap-1 overflow-y-auto" aria-label="選択したユーザー" role="group">
          {selected.map(user => <Button key={user.id} type="button" variant="secondary" size="sm" className="max-w-full"
            label={accountLabel(user) + " の選択を解除"} aria-label={accountLabel(user) + " の選択を解除"}
            onClick={() => toggle(user)} isDisabled={save.isPending}>
            <span className="flex min-w-0 items-center gap-1"><span className="truncate">{accountLabel(user)}</span>
              <X size={14} aria-hidden="true" className="shrink-0" /></span>
          </Button>)}
        </div>}
        {results.isPending || draft.trim() !== term ? <LoadingRows count={3} /> : results.isError ?
          <ListError title="ユーザーを取得できませんでした。" query={results} /> :
          <div key={page + ":" + term} role="group" aria-label="検索結果" className="membership-options">
            {!results.data.accounts.length && <EmptyState isCompact title={term
              ? "一致するユーザーがいません。" : "追加できるユーザーがいません。"}
              description="所属済みのユーザーと無効なユーザーは表示されません。" />}
            {results.data.accounts.map(user => {
              const checked = selected.some(entry => entry.id === user.id);
              return <Button type="button" key={user.id} label={accountLabel(user)} variant="ghost"
                aria-pressed={checked} isDisabled={save.isPending || (!checked && full)} onClick={() => toggle(user)}
                endContent={checked && <Check aria-hidden="true" size={16} />}>
                <UserLabel account={user} />
              </Button>;
            })}
          </div>}
        <ListPagination inDialog page={page} hasMore={results.data?.hasMore} onPageChange={setPage} />
        {save.error && <Banner status="error" role="alert" title={save.error.message} />}
      </div>
      <DialogActions onClose={dismiss} disabled={!selected.length} pending={save.isPending} submit="ユーザーを追加"
        start={<span className="text-xs text-(--color-text-secondary)" aria-live="polite">{selected.length} / {maxMembershipBatch}人を選択</span>} />
    </form>
  </ResourceDialog>;
}

export function AccountDirectory({ org, canManage, options = [] }: { org?: Organization; canManage: boolean; options?: OrganizationRef[] }) {
  const { organization, user, status: accountStatus = "", provider = "", role = "" } = useSearch({ from: "/" });
  const update = useUpdateFilters();
  const link = useResourceLink();
  const query = useQueryClient();
  const toast = useToast();
  const { text: draft, term: search, setText: setDraft, page, setPage } = useListPosition(
    org ? "members:" + org.id : "users", [accountStatus, provider, role, organization], !user);
  const sort = useListSort({ members: !!org, onChange: () => setPage(1) });
  const [membership, setMembership] = useState<MembershipChange>();
  async function saved() {
    setMembership(undefined);
    toast({ body: "組織のメンバーを更新しました。" });
    await Promise.all([accountsKey, organizationsKey, ["admin-audit"], ["scoped-keys"]].map(queryKey => query.invalidateQueries({ queryKey })));
  }
  const fetchAccounts = (page: number) => environmentApi<AccountPage>(`/accounts?${new URLSearchParams({
      page: String(page), q: search, role, provider, ...(org ? { membershipStatus: accountStatus } : { status: accountStatus }), sort: sort.field === "createdAt" ? "created" : sort.field,
      direction: sort.order, organizationId: organization ?? "",
    })}`);
  const download = useMutation({
    mutationFn: async () => {
      const rows = [["ユーザーID", "名前", "メールアドレス", "組織", "ログイン方式", "状態", "ログイン回数", "最終ログイン", "作成日"]];
      for (let i = 1; ; i++) {
        const batch = await fetchAccounts(i);
        for (const u of batch.accounts) rows.push([u.id, u.name ?? "", u.email ?? "",
          u.organizations.map(o => o.name).join(", "), u.provider, u.disabledAt ? "無効" : "有効",
          String(u.signInCount), u.lastSignInAt ?? "", u.createdAt ?? ""]);
        if (!batch.hasMore) break;
      }
      downloadCsv("users.csv", rows);
    },
    onError: () => toast({ body: "ユーザー一覧をダウンロードできませんでした。" }),
  });
  const accounts = useQuery({
    queryKey: [...accountsKey, org ? "members" : "directory", search, page, accountStatus, provider, role, organization, sort.field, sort.order],
    queryFn: () => fetchAccounts(page), enabled: !user,
    retry: false,
    refetchOnWindowFocus: false,
  });
  if (user) return null;
  const filters = Boolean(draft || accountStatus || provider || role || (!org && organization));
  const authentication = { label: "認証方式", icon: Plus, value: provider, options: { "": "すべての認証方式", ...providerLabels },
    onChange: value => { update({ provider: value || undefined }); setPage(1); } } satisfies Filter;
  const byOrganization = { label: "組織", icon: Building2, searchLabel: "組織を検索", value: organization ?? "",
    options: { "": "すべての組織", none: "所属なし", ...(organization && organization !== "none" ? { [organization]: "選択した組織" } : {}),
      ...Object.fromEntries(options.map(o => [o.id, o.name])) },
    onChange: value => { setPage(1); update({ organization: value || undefined }); } } satisfies Filter;
  return <>
    <div className="resource-toolbar">
      <ListSearch label="名前・メールアドレス・IDで検索" value={draft} onChange={setDraft} />
      {org && <ListFilter {...authentication} />}
      {org && <ListFilter label="ロール" icon={Contact} value={role} options={{ "": "すべてのロール", ...roleLabels,
          ...Object.fromEntries((org.customRoles ?? []).map(r => [r.slug, r.name])) }}
        onChange={value => { update({ role: value || undefined }); setPage(1); }} />}
      <ListFilter label={org ? "メンバーの状態" : "状態"} icon={Plus} value={accountStatus} options={accountStatuses}
        onChange={value => { update({ status: value || undefined }); setPage(1); }} />
      {!org && <MoreFilters filters={[authentication, byOrganization]} />}
      {filters && <Button variant="ghost" size="sm" label="クリア" onClick={() => {
        setDraft(""); setPage(1);
        update({ provider: undefined, status: undefined, role: undefined, organization: org?.id });
      }} />}
      <IconButton className="resource-export" variant="ghost" size="sm" label="CSVをダウンロード" icon={<Download size={16} />}
        isDisabled={download.isPending || draft.trim() !== search || accounts.isFetching || !accounts.data?.accounts.length}
        onClick={() => download.mutate()} />
      {org && canManage && <Button size="sm" className="resource-primary" variant="primary" label="ユーザーを追加" onClick={() => setMembership({ kind: "add" })} />}
    </div>
    {accounts.isPending ? <LoadingRows /> : accounts.isError ? <ListError query={accounts} title="ユーザーを取得できませんでした。" /> :
      !accounts.data.accounts.length ? <Card padding={0} className="resource-table"><ResourceEmpty icon={UserRound} title={filters ? "一致するユーザーはいません。" : "ユーザーはいません。"} /></Card> :
      <Card padding={0} className={org ? "resource-table account-table organization-people" : "resource-table account-table"}>
        <Table className={adminListTable} aria-label={org ? "組織のユーザー" : "ユーザー一覧"}>
          <TableHeader><TableRow>
            <SortHeader sort={sort} field="name" label="ユーザー" className={org ? "w-[26%]" : "w-[30%] xl:w-[27.5%]"} />
            <TableHeaderCell scope="col" className="account-assignment">{org ? "認証方式" : "組織"}</TableHeaderCell>
            {org && <TableHeaderCell scope="col" className="account-assignment w-24 xl:w-[10%]">ロール</TableHeaderCell>}
            <TableHeaderCell scope="col" className={org ? "w-20 xl:w-[10%]" : "w-20 xl:w-[11%]"}>状態</TableHeaderCell>
            <SortHeader sort={sort} field="sign-ins" label="ログイン回数" className="account-history w-[8.375rem] xl:w-[12%]" />
            <SortHeader sort={sort} field="last-sign-in" label="最終ログイン" className={org ? "account-history w-[8.375rem]" : "account-history w-36 xl:w-[14.7%]"} />
            <SortHeader sort={sort} field="createdAt" label="作成日" className={org ? "account-created w-[7.5rem]" : "account-created w-32 xl:w-[13%]"} />
            <TableHeaderCell scope="col" className={org ? "w-14 xl:w-[5.5%]" : "w-10"}><span className="sr-only">操作</span></TableHeaderCell>
          </TableRow></TableHeader>
          <TableBody>{accounts.data.accounts.map(user => {
            const membership = user.organizations.find(o => o.id === org?.id);
            const name = accountIdentity(user);
            const orgNames = user.organizations.map(o => o.name).join("、");
            const role = membership?.role ?? "member";
            const roleName = membership ? getRoleName(membership) : "";
            const active = membership?.active !== false;
            return <TableRow key={user.id}>
              <TableCell>
                <Link to="/" search={{ section: "users", user: user.id, organization }} className="resource-row-link" title={name}>
                  <UserLabel account={user} />
                </Link>
              </TableCell>
              <TableCell className="account-assignment">{org ? providerLabels[user.provider] : <div className="truncate" title={orgNames}>{orgNames || "—"}</div>}</TableCell>
              {org && <TableCell className="account-assignment wrap-anywhere">{roleName}</TableCell>}
              <TableCell><DotStatus active={org ? active : !user.disabledAt} />
                {org && user.disabledAt && <div className="text-xs text-(--color-text-secondary)">アカウント無効</div>}</TableCell>
              <TableCell className="account-history">{user.signInCount}</TableCell>
              <TableCell className="account-history">{user.lastSignInAt ? <ListTimestamp value={user.lastSignInAt} /> : "—"}</TableCell>
              <TableCell className="account-created">{user.createdAt ? <ListTimestamp value={user.createdAt} /> : "—"}</TableCell>
              <TableCell>{org && canManage ? <DropdownMenu presentation="popover" alignment="end"
                renderTrigger={props => <IconButton {...props} label={name + " の操作"} size="sm" variant="ghost" icon={<Ellipsis size={16} />} />}>
                <DropdownMenuItem label="ユーザーの詳細" {...link({ section: "users", user: user.id, organization })} />
                <DropdownMenuItem label="ロールを編集" onClick={() => setMembership({ kind: "role", account: user, role })} />
                <DropdownMenuItem label={active ? "メンバーを無効化" : "メンバーを有効化"}
                  onClick={() => setMembership({ kind: active ? "disable" : "enable", account: user, role })} />
                <DropdownMenuItem variant="destructive" label="組織から削除" onClick={() => setMembership({ kind: "remove", account: user, role })} />
              </DropdownMenu> : <ChevronRight size={16} aria-hidden="true" className="resource-chevron" />}</TableCell>
            </TableRow>;
          })}</TableBody>
        </Table>
      </Card>}
    <ListPagination page={page} hasMore={accounts.data?.hasMore} onPageChange={setPage} />
    {org && membership && (membership.kind === "add"
      ? <AddUsersDialog org={org} onSave={saved} close={() => setMembership(undefined)} />
      : <MembershipDialog org={{ ...org, role: membership.role }} label={accountIdentity(membership.account)}
        subject={membership.account.id} action={membership.kind} onSave={saved} onClose={() => setMembership(undefined)} />)}
  </>;
}
