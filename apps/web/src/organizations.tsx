import { readCreated, useDateFilter, writeCreated } from "./resource-date";
import { CopyValue, DetailCard, DialogActions, DotStatus, Fields, ListHeader, ResourceDialog, ResourceEmpty } from "./resource-ui";
import { MetadataCard } from "./resource-metadata";
import { downloadCsv } from "./download-csv";
import { IconButton } from "@astryxdesign/core/IconButton";
import { ListError, ListPagination, ListSearch, SortHeader, useListSort } from "./list-controls";
import { ListTimestamp } from "./list-timestamp";
import { OrganizationDirectory } from "./organization-directory";
import { useToast } from "@astryxdesign/core/Toast";
import { Card } from "@astryxdesign/core/Card";
import { Banner } from "@astryxdesign/core/Banner";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { LoadingRows } from "./loading";
import { Button } from "@astryxdesign/core/Button";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { TextArea } from "@astryxdesign/core/TextArea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useSearch, useNavigate } from "@tanstack/react-router";
import { ListFilter, MoreFilters, useUpdateFilters } from "./list-filter";
import { Building2, ChevronRight, Download, Plus, Users, X } from "lucide-react";
import { useListPosition } from "./list-position";
import { useRef, useState, type ClipboardEvent } from "react";
import { environmentApi } from "./admin-api";
import { adminListTable } from "./admin-list-table";
import { FormTextInput } from "./form-text-input";

import { useOrganization, organizationsKey, type Organization, type OrganizationPage, type OrganizationRef } from "./organization-options";

const providerOptions = { "": "すべて", entra: "Microsoft Entra ID" };
const statusOptions = { "": "すべての状態", enabled: "有効", inactive: "無効", unset: "未設定" };

function Domains({ domains }: { domains: string[] }) {
  if (!domains.length) return <span className="text-(--color-text-secondary)">—</span>;
  return <span className="flex min-w-0 items-center gap-1" title={domains.join("、")}>
    <span className="truncate">{domains[0]}</span>
    {domains.length > 1 && <span className="shrink-0 text-xs text-(--color-text-secondary)">+{domains.length - 1}</span>}
  </span>;
}

function provider(enabled: boolean, configured: boolean) {
  return configured || enabled ? <DotStatus active={enabled} label={enabled ? "Entra ID" : "Entra ID（無効）"} />
    : <span className="text-(--color-text-secondary)">—</span>;
}

export function Organizations({ canManage }: { canManage: boolean }) {
  const { organization: selected, sso = "", sync = "", ssoProvider = "", syncProvider = "", users = "", created: period } = useSearch({ from: "/" });
  const range = readCreated(period);
  const update = useUpdateFilters();
  const navigate = useNavigate();
  const query = useQueryClient();
  const { page, setPage, text: filter, setText: setFilter, term: search } = useListPosition(
    "organizations", [sso, sync, ssoProvider, syncProvider, users, period], !selected);
  const sort = useListSort({ onChange: () => setPage(1) });
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [domains, setDomains] = useState<DomainField[]>([]);
  const trigger = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const filtered = !!(filter || range || users || sso || sync || ssoProvider || syncProvider);
  function change(key: "sso" | "sync" | "ssoProvider" | "syncProvider" | "users" | "created", value?: string) {
    setPage(1);
    update({ [key]: value || undefined });
  }
  const created = useDateFilter({ range, onChange: value => change("created", writeCreated(value)) });
  const cleared = { sso: undefined, sync: undefined, ssoProvider: undefined, syncProvider: undefined, users: undefined, created: undefined };
  function resetSearch() {
    setFilter("");
    setPage(1);
  }
  const fetchPage = (index: number) => environmentApi<OrganizationPage>("/organizations?" +
    new URLSearchParams({ page: String(index), q: search, from: range?.from ?? "", to: range?.to ?? "", users, sso, sync, ssoProvider, syncProvider, sort: sort.field, direction: sort.order }));
  const organizations = useQuery({
    queryKey: [...organizationsKey, page, search, range, users, sso, sync, ssoProvider, syncProvider, sort.field, sort.order],
    queryFn: () => fetchPage(page), enabled: !selected, retry: false,
  });
  const detail = useOrganization(selected);
  const download = useMutation({
    mutationFn: async () => {
      const rows = [["組織名", "ドメイン", "Single Sign-On", "Directory Sync", "ユーザー", "登録日", "組織ID"]];
      for (let i = 1; ; i++) {
        const batch = await fetchPage(i);
        for (const o of batch.organizations) rows.push([o.name, o.domains.join(", "), o.sso ? "Entra ID" : o.ssoProvider ? "Entra ID（無効）" : "",
          o.sync ? "Entra ID" : o.syncProvider ? "Entra ID（無効）" : "", String(o.memberCount), o.createdAt, o.id]);
        if (!batch.hasMore) break;
      }
      downloadCsv("organizations.csv", rows);
    },
    onError: () => toast({ body: "組織一覧をダウンロードできませんでした。" }),
  });
  const toast = useToast();
  const create = useMutation({
    mutationFn: (values: { name: string; domains: string[]; externalId: string }) => environmentApi<OrganizationRef>("/organizations", "POST", values),
    async onSuccess(org) {
      toast({ body: "組織を作成しました。" });
      resetSearch();
      await query.invalidateQueries({ queryKey: organizationsKey });
      void query.invalidateQueries({ queryKey: ["admin-audit"] });
      setOpen(false);
      void navigate({ to: "/", search: { section: "organizations", organization: org.id, ...cleared } });
    },
  });

  const domainNames = domains.map(field => field.value.trim().toLowerCase()).filter(Boolean);
  const duplicate = new Set(domainNames).size !== domainNames.length;
  const canCreate = !create.isPending && !!name.trim() && !duplicate;
  function close() {
    if (!create.isPending) setOpen(false);
  }

  if (selected) {
    if (detail.isPending) return <LoadingRows />;
    if (!detail.data) return <div className="space-y-4"><Link to="/" search={{ section: "organizations" }}>← 組織</Link>
      <ListError query={detail} title="組織を表示できませんでした。" /></div>;
    return <OrganizationDetails key={selected} org={detail.data} canManage={canManage} />;
  }
  return <section aria-label="組織">
    <ListHeader title="組織" action={canManage && <Button ref={trigger} type="button" size="sm" variant="primary" className="resource-primary"
      label="組織を作成" aria-haspopup="dialog" onClick={() => { setDomains([newDomain()]); setName(""); create.reset(); setOpen(true); }} />} />
    <div className="resource-toolbar">
      <ListSearch label="組織名・ドメイン・IDで検索" value={filter} onChange={setFilter} />
      <ListFilter label="SSOプロバイダー" icon={Plus} value={ssoProvider} options={providerOptions}
        onChange={value => change("ssoProvider", value)} />
      <ListFilter label="SSOの状態" icon={Plus} value={sso} options={statusOptions}
        onChange={value => change("sso", value)} />
      <ListFilter label="同期プロバイダー" icon={Plus} value={syncProvider} options={providerOptions}
        onChange={value => change("syncProvider", value)} />
      <ListFilter label="ユーザー" icon={Users} value={users}
        options={{ "": "すべての組織", assigned: "ユーザーあり", empty: "ユーザーなし" }}
        onChange={value => change("users", value)} />
      <MoreFilters filters={[
        { label: "同期の状態", icon: Plus, value: sync, options: statusOptions, onChange: value => change("sync", value) },
        created.filter,
      ]} />
      {created.dialog}
      {filtered && <Button variant="ghost" size="sm" label="クリア" onClick={() => { resetSearch(); update(cleared); }} />}
      <IconButton className="resource-export" size="sm" variant="ghost" label="CSVをダウンロード" icon={<Download size={16} />}
        isDisabled={download.isPending || filter.trim() !== search || organizations.isFetching || organizations.isError || !organizations.data?.organizations.length} onClick={() => download.mutate()} />
    </div>
    {organizations.isError
      ? <ListError query={organizations} title="組織一覧を読み込めませんでした。" />
      : organizations.isPending ? <LoadingRows />
      : !organizations.data?.organizations.length ?
        <Card padding={0} className="resource-table">
          <ResourceEmpty icon={Building2} title={filtered ? "一致する組織はありません。" : "登録済みの組織はありません。"} />
        </Card>
      : <Card padding={0} className="resource-table organization-table">
        <Table aria-label="組織一覧" className={adminListTable}>
          <TableHeader><TableRow>
            <SortHeader sort={sort} field="name" label="組織名" className="w-[18.75%]" />
            <TableHeaderCell scope="col">ドメイン</TableHeaderCell>
            <TableHeaderCell scope="col" className="w-[17%]">Single Sign-On</TableHeaderCell>
            <TableHeaderCell scope="col" className="w-[15.6%]">Directory Sync</TableHeaderCell>
            <TableHeaderCell scope="col" className="w-24 xl:w-[8.3%]">ユーザー</TableHeaderCell>
            <SortHeader sort={sort} field="createdAt" label="作成日" className="w-52 xl:w-[20.6%]" />
            <TableHeaderCell scope="col" className="w-10 xl:w-[4.2%]"><span className="sr-only">詳細</span></TableHeaderCell>
          </TableRow></TableHeader>
          <TableBody>
            {organizations.data.organizations.map(org => <TableRow key={org.id}>
              <TableCell className="wrap-anywhere font-medium">
                <Link to="/" search={{ section: "organizations", organization: org.id }} className="resource-row-link block truncate" title={org.name}>{org.name}</Link>
              </TableCell>
              <TableCell><Domains domains={org.domains} /></TableCell>
              <TableCell>{provider(org.sso, !!org.ssoProvider)}</TableCell>
              <TableCell>{provider(org.sync, !!org.syncProvider)}</TableCell>
              <TableCell>{org.memberCount || "—"}</TableCell>
              <TableCell className="whitespace-nowrap"><ListTimestamp format="inline" value={org.createdAt} /></TableCell>
              <TableCell><ChevronRight className="resource-chevron" size={16} aria-hidden="true" /></TableCell>
            </TableRow>)}
          </TableBody>
        </Table>
      </Card>}
    <ListPagination page={page} hasMore={organizations.data?.hasMore} onPageChange={setPage} />
    {open && <ResourceDialog open width={600} title="組織を作成" onClose={close} showClose={!create.isPending} returnTo={trigger}
      firstField={() => form.current?.querySelector<HTMLInputElement>('input[name="name"]') ?? null}>
      <form ref={form} onSubmit={event => {
        event.preventDefault();
        if (!canCreate) return;
        const externalId = String(new FormData(event.currentTarget).get("externalId") ?? "").trim();
        create.mutate({ name: name.trim(), externalId, domains: domainNames });
      }}>
        <div className="space-y-5">
          <FormTextInput label="組織名" htmlName="name" placeholder="組織名を入力" required maxLength={100}
            value={name} onChange={setName} isDisabled={create.isPending} />
          <DomainFields fields={domains} onChange={setDomains} pending={create.isPending} duplicate={duplicate} />
          <FormTextInput label="外部ID" htmlName="externalId" placeholder="組織ID（任意）" description={externalIdHelp}
            maxLength={64} isDisabled={create.isPending} />
          {create.error && <Banner status="error" role="alert" title={create.error.message} />}
        </div>
        <DialogActions onClose={close} pending={create.isPending} disabled={!canCreate} submit="組織を作成" />
      </form>
    </ResourceDialog>}
  </section>;
}

const externalIdHelp = "自社システムの組織と紐づけるための識別子です。";
const domainHelp = "SSOの接続先を判定するため、組織が使用しているメールアドレスのドメインを登録します。";
type DomainField = { id: string; value: string };
function newDomain(value = ""): DomainField { return { id: crypto.randomUUID(), value }; }

function DomainFields({ fields, onChange, pending, duplicate }: {
  fields: DomainField[]; onChange: (fields: DomainField[]) => void; pending: boolean; duplicate: boolean;
}) {
  const [pasteError, setPasteError] = useState("");
  const list = useRef<HTMLDivElement>(null);
  function update(rows: DomainField[], focus?: number) {
    setPasteError("");
    onChange(rows);
    if (focus !== undefined) requestAnimationFrame(() => list.current?.querySelectorAll("input")[focus]?.focus());
  }
  function paste(event: ClipboardEvent, index: number) {
    const entries = event.clipboardData.getData("text").split(/[\r\n,]+/).map(value => value.trim()).filter(Boolean);
    if (entries.length < 2) return;
    event.preventDefault();
    if (fields.length + entries.length - 1 > 10 || entries.some(value => value.length > 253)) {
      setPasteError("ドメインは1件253文字以内で、合計10件まで登録できます。");
      return;
    }
    update([...fields.slice(0, index), ...entries.map(newDomain), ...fields.slice(index + 1)], index + entries.length - 1);
  }
  return <div ref={list} className="space-y-2">
    {fields.map((field, index) => <div key={field.id} className="flex items-end gap-2" onPaste={event => paste(event, index)}>
      <FormTextInput label={index ? `ドメイン ${index + 1}` : "ドメイン"} isLabelHidden={index > 0}
        placeholder="example.com（任意）" value={field.value} containerClassName="min-w-0 flex-1"
        autoComplete="off" maxLength={253} isDisabled={pending} onChange={value =>
          update(fields.map(row => row === field ? { ...row, value } : row))} />
      {fields.length > 1 && <IconButton type="button" size="sm" variant="ghost" label={`ドメイン ${index + 1}を削除`}
        icon={<X size={16} />} isDisabled={pending}
        onClick={() => update(fields.filter(row => row !== field), Math.min(index, fields.length - 2))} />}
    </div>)}
    <p className="text-xs text-(--color-text-secondary)">{domainHelp}</p>
    {duplicate && <Banner role="alert" status="error" title="同じドメインが複数入力されています。" />}
    {pasteError && <Banner role="alert" status="error" title={pasteError} />}
    <Button type="button" size="sm" variant="ghost" icon={<Plus size={14} />} label="ドメインを追加"
      isDisabled={pending || fields.length >= 10} onClick={() => update([...fields, newDomain()], fields.length)} />
  </div>;
}

type Policy = { networks: string[]; requireMfa: boolean };
export function AccessPolicy({ id, name }: OrganizationRef) {
  const query = useQueryClient();
  const toast = useToast();
  const [draft, setDraft] = useState<Policy>();
  const path = "/access-policy/" + encodeURIComponent(id);
  const load = useMutation({
    mutationFn: () => environmentApi<Policy>(path),
    onSuccess: setDraft,
  });
  const save = useMutation({
    mutationFn: (policy: Policy) => environmentApi(path, "PUT", policy),
    onSuccess: () => {
      setDraft(undefined);
      toast({ body: "アクセス制限を更新しました。" });
      void query.invalidateQueries({ queryKey: organizationsKey });
      void query.invalidateQueries({ queryKey: ["admin-audit"] });
    },
  });
  const networks = draft?.networks.map(s => s.trim()).filter(Boolean) ?? [];
  const unchanged = draft?.requireMfa === load.data?.requireMfa && networks.join("\n") === load.data?.networks.join("\n");
  function close() { if (!save.isPending) setDraft(undefined); }
  return <>
    <Button type="button" size="sm" variant="secondary" label={id === "all" ? "多要素認証の設定" : "アクセス制限"}
      isDisabled={load.isPending} onClick={() => { save.reset(); load.mutate(); }} />
    {load.error && <Banner status="error" role="alert" title={load.error.message} />}
    {draft && <ResourceDialog open title={name + "のアクセス制限"} width={540} showClose={!save.isPending}
      description="ログイン時に、全体設定と所属するすべての組織の条件を適用します。"
      onClose={close}>
      <form onSubmit={e => {
        e.preventDefault();
        if (!unchanged && !save.isPending) save.mutate({ ...draft, networks });
      }}>
        <fieldset disabled={save.isPending} className="space-y-4">
        <CheckboxInput label="多要素認証を必須にする" value={draft.requireMfa}
          onChange={requireMfa => setDraft({ ...draft, requireMfa })} />
        {id !== "all" && <TextArea label="許可するIPアドレス・CIDR（1行に1件、空欄で組織の制限を解除）"
          rows={5} value={draft.networks.join("\n")} onChange={value => setDraft({...draft, networks:value.split("\n")})} />}
        {save.error && <Banner status="error" role="alert" title={save.error.message} />}
        </fieldset>
        <DialogActions onClose={close} pending={save.isPending} disabled={unchanged} />
      </form>
    </ResourceDialog>}
  </>;
}

function OrganizationDetails({ org, canManage }: { org: Organization; canManage: boolean }) {
  const [mode, setMode] = useState<"edit" | "add" | "remove" | "delete">();
  const [domain, setDomain] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [name, setName] = useState(org.name);
  const [externalId, setExternalId] = useState(org.externalId ?? "");
  const unchanged = name.trim() === org.name && externalId.trim() === (org.externalId ?? "");
  const duplicateDomain = org.domains.includes(domain.trim().toLowerCase());
  const invalid = mode === "edit" ? !name.trim() || unchanged : mode === "delete" ? confirmation !== org.name
    : mode === "add" && (!domain.trim() || duplicateDomain);
  const navigate = useNavigate();
  const query = useQueryClient();
  const toast = useToast();
  const titles = { edit: "組織の詳細を編集", add: "ドメインを追加", remove: "ドメインを削除", delete: "組織を削除" };
  const save = useMutation({
    mutationFn: () => mode === "delete"
      ? environmentApi(`/organizations/${org.id}/delete`, "POST", { name: confirmation })
      : environmentApi(`/organizations/${org.id}`, "PATCH", {
          name: mode === "edit" ? name.trim() : org.name,
          externalId: mode === "edit" ? externalId.trim() : org.externalId,
          domains: mode === "add" ? [...org.domains, domain.trim()] : mode === "remove" ? org.domains.filter(item => item !== domain) : org.domains,
        }),
    async onSuccess() {
      if (mode === "delete") await navigate({ to: "/", search: { section: "organizations" } });
      toast({ body: mode === "delete" ? "組織を削除しました。" : "組織情報を更新しました。" });
      setMode(undefined);
      for (const queryKey of [organizationsKey, ["admin-accounts"], ["admin-user-invitations"], ["admin-audit"], ["admin-settings"]])
        void query.invalidateQueries({ queryKey });
    },
  });
  function open(next: keyof typeof titles, domain = "") {
    save.reset();
    setMode(next);
    setName(org.name);
    setExternalId(org.externalId ?? "");
    setDomain(domain);
    setConfirmation("");
  }
  function close() { if (!save.isPending) setMode(undefined); }
  const settings = <div className="resource-stack">
    <DetailCard title="組織の詳細" action={canManage && <Button size="sm" variant="secondary" label="詳細を編集" onClick={() => open("edit")} />}>
      <Fields values={{ 名前: org.name, 外部ID: org.externalId || "未設定", 作成日: <ListTimestamp value={org.createdAt} format="inline" /> }} />
    </DetailCard>
    <DetailCard title="ドメイン">
      <p>{domainHelp}</p>
      {canManage && <div><Button size="sm" variant="secondary" label="ドメインを追加" icon={<Plus size={14} />}
        isDisabled={org.domains.length >= 10} onClick={() => open("add")} /></div>}
      {org.domains.length ? <Card padding={0} className="resource-table">
        <Table className={adminListTable} aria-label="登録ドメイン">
          <TableHeader><TableRow>
            <TableHeaderCell>ドメイン</TableHeaderCell>
            {canManage && <TableHeaderCell className="w-20 text-right">操作</TableHeaderCell>}
          </TableRow></TableHeader>
          <TableBody>{org.domains.map(domain => <TableRow key={domain}>
            <TableCell><CopyValue label="ドメイン" value={domain} wrap /></TableCell>
            {canManage && <TableCell className="text-right"><Button variant="ghost" size="sm" label="削除" aria-label={domain + "を削除"}
              onClick={() => open("remove", domain)} /></TableCell>}
          </TableRow>)}</TableBody>
        </Table>
      </Card> : <p>登録されたドメインはありません。</p>}
    </DetailCard>
    <MetadataCard queryKey={organizationsKey} metadata={org.metadata} canManage={canManage} path={`/organizations/${org.id}/metadata`} />
    {canManage && <>
      <DetailCard title="認証とアクセス制限" action={<AccessPolicy id={org.id} name={org.name} />}>
        <Fields values={{ 多要素認証: org.requireMfa ? "必須" : "任意", IPアドレス制限: org.networks.length ? org.networks.join("、") : "なし" }} />
      </DetailCard>
      <DetailCard title="組織を削除" danger action={<Button size="sm" variant="destructive" label="組織を削除" onClick={() => open("delete")} />}>
        <p>所属ユーザー、招待、接続、アクセス設定が残っている組織は削除できません。</p>
      </DetailCard>
    </>}
  </div>;
  return <>
    <OrganizationDirectory org={org} canManage={canManage} settings={settings} onAddDomain={() => open("add")} />
    {canManage && mode && <ResourceDialog open title={titles[mode]} width={mode === "edit" ? 600 : 540} onClose={close} showClose={!save.isPending}>
      <form onSubmit={event => {
        event.preventDefault();
        if (!invalid && !save.isPending) save.mutate();
      }}>
        <fieldset className="space-y-4" disabled={save.isPending}>
          {mode === "delete" ? <>
            <p className="wrap-anywhere text-sm">この操作は取り消せません。確認のため「{org.name}」と入力してください。</p>
            <FormTextInput label="組織名" value={confirmation} onChange={setConfirmation} required />
          </> : mode === "add" ? <FormTextInput label="ドメイン" placeholder="example.com"
            description={duplicateDomain ? "このドメインはすでに登録されています。" : domainHelp}
            value={domain} onChange={setDomain} required maxLength={253} />
          : mode === "remove" ? <p className="wrap-anywhere text-sm">「{domain}」をこの組織から削除します。</p> : <>
            <FormTextInput label="組織名" htmlName="name" value={name} onChange={setName} required maxLength={100} />
            <FormTextInput label="外部ID" htmlName="externalId" value={externalId} onChange={setExternalId} description={externalIdHelp} maxLength={64} />
          </>}
          {save.error && <Banner status="error" role="alert" title={save.error.message} />}
        </fieldset>
        <DialogActions onClose={close} danger={mode === "delete" || mode === "remove"} pending={save.isPending}
          disabled={invalid}
          submit={mode === "delete" || mode === "remove" ? "削除する" : mode === "add" ? "追加する" : "変更を保存"} />
      </form>
    </ResourceDialog>}
  </>;
}
