import { Avatar } from "@astryxdesign/core/Avatar";
import { OrganizationSignIn } from "./organization-sign-in";
import { OrganizationRoles } from "./organization-roles";
import { AccountDirectory } from "./account-directory";
import { UserInvitations, useInvitationFilters } from "./user-invitations";
import { DetailHeader, DialogActions, DotStatus, ResourceDialog, ResourceEmpty, ResourceTabs, useResourceLink } from "./resource-ui";
import { ResourceEvents } from "./resource-events";
import { ListError, ListSearch } from "./list-controls";
import { StatusBadge } from "./status-badge";
import { Plus, UsersRound } from "lucide-react";
import { useToast } from "@astryxdesign/core/Toast";
import { Card } from "@astryxdesign/core/Card";
import { Heading } from "@astryxdesign/core/Heading";
import { Button } from "@astryxdesign/core/Button";
import { TextArea } from "@astryxdesign/core/TextArea";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { environmentApi } from "./admin-api";
import { FormTextInput } from "./form-text-input";
import { LoadingRows } from "./loading";
import { Link, useSearch } from "@tanstack/react-router";
import type { ReactNode } from "react";
import microsoftLogo from "./microsoft-logo.png";
import type { Organization } from "./organization-options";

type Group = { id: string; displayName: string; members: string[]; role: "admin" | "member" };
type Directory = {
  origin: boolean; url: string; enabled: boolean; lastSync: string | null;
  sso: boolean; tenant: string | null; entity: string; callback: string;
  users: { id: string; email: string; name: string | null; active: boolean }[];
  groups: Group[];
};
const titles = { sso: "SSOを設定", disable: "SSOを無効化", issue: "トークンを発行", revoke: "トークンを失効", role: "組織内の権限を変更", token: "SCIMトークン" };

import { ScopedKeys } from "./scoped-api-keys";

const tabs = { features: "機能", people: "ユーザー", groups: "グループ", invitations: "招待", roles: "ロール", keys: "APIキー", events: "監査ログ", settings: "設定" };
const destination = (organization: string, tab?: string) => ({ section: "organizations" as const, organization, tab });

function Feature({ org, canManage, directory = false }: { canManage: boolean; org: Organization; directory?: boolean }) {
  const link = useResourceLink();
  const enabled = directory ? org.sync : org.sso;
  const configured = directory ? org.syncProvider : org.ssoProvider;
  return <div className="space-y-3">
    <Heading level={2} className="text-lg!">{directory ? "ユーザーのプロビジョニング" : "認証"}</Heading>
    <Card padding={0} className="resource-card">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2">
          <Heading level={3} className="text-base!">{directory ? "Directory Sync" : "Single Sign-On"}</Heading>
          <p className="text-(--color-text-secondary)">{directory ? "Microsoft Entra ID からユーザーとグループを同期します。" : "Microsoft Entra ID（SAML）でサインインします。"}</p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            {canManage && <Button size="sm" variant="secondary" label={configured ? "接続を表示" : "接続を設定"}
              {...link(destination(org.id, directory ? "directory" : "sso"))} />}
            <DotStatus active={enabled} label={enabled ? directory ? "トークン発行済み" : "有効" : configured ? "無効" : "未設定"} />
          </div>
        </div>
        {configured && <div className="flex items-center gap-2 text-lg font-semibold md:border-l md:border-(--color-border) md:px-6 md:py-4">
          <img alt="" src={microsoftLogo} width={28} height={28} />Entra ID
        </div>}
      </div>
    </Card>
    <OrganizationSignIn org={org} canManage={canManage} policy={directory ? "jitEnabled" : "requireSso"} />
  </div>;
}

export function OrganizationDirectory({ org, settings, onAddDomain, canManage }: {
  org: Organization; settings: ReactNode; onAddDomain: () => void; canManage: boolean;
}) {
  const { tab: requested } = useSearch({ from: "/" });
  const connection = canManage && (requested === "sso" || requested === "directory");
  const visible = Object.fromEntries(Object.entries(tabs).filter(([key]) => canManage || (key !== "groups" && key !== "keys")));
  const tab = requested === "domains" ? "settings" : requested && Object.hasOwn(visible, requested) ? requested : "features";
  const invitations = useInvitationFilters();
  return <section className="organization-detail" aria-label="組織の詳細">
    <DetailHeader parent="組織" back={{ section: "organizations" }} name={org.name} id={org.id} idLabel="組織ID"
      avatar={<Avatar alt="" name={org.name} size={60} shape="rounded" tooltip={false} />} subtitle={org.domains.length ? org.domains.join("、") : canManage && tab !== "settings" &&
        <Button size="sm" type="button" variant="ghost" label="ドメインを追加" icon={<Plus size={14} />}
          aria-haspopup="dialog" onClick={onAddDomain} />} />
    <ResourceTabs label="組織の詳細" tabs={visible} current={tab} destination={key => destination(org.id, key === "features" ? undefined : key)} />
    {connection ? <>
      <Link to="/" search={destination(org.id)} className="mb-4 inline-block text-sm underline">機能に戻る</Link>
      <ConnectionPanel key={requested} org={org} tab={requested} />
    </> : tab === "groups" ? <ConnectionPanel org={org} tab={tab} /> :
      tab === "people" ? <AccountDirectory org={org} canManage={canManage} /> :
      tab === "invitations" ? <UserInvitations org={org} filters={invitations} canManage={canManage} /> :
      tab === "events" ? <ResourceEvents organizationId={org.id} /> :
      tab === "roles" ? <OrganizationRoles org={org} canManage={canManage} /> :
      tab === "keys" ? <ScopedKeys owner={{ organizationId: org.id }} canManage={canManage} /> :
      tab === "settings" ? settings :
      <div className="space-y-8"><Feature canManage={canManage} org={org} /><Feature canManage={canManage} org={org} directory /></div>}
  </section>;
}

function OrganizationGroups({ groups, edit }: { groups: Group[]; edit: (group: Group) => void }) {
  const [search, setSearch] = useState("");
  const term = search.trim().toLowerCase();
  const matches = groups.filter(group => [group.displayName, group.id].some(value => value.toLowerCase().includes(term)));
  return <>
    <div className="resource-toolbar">
      <ListSearch label="グループ名・IDで検索" value={search} onChange={setSearch} />
      {search && <Button size="sm" variant="ghost" label="クリア" onClick={() => setSearch("")} />}
    </div>
    <Card padding={0} className="resource-table">
      {!matches.length ? <ResourceEmpty icon={UsersRound} title={term ? "一致するグループはありません。" : "同期されたグループはありません。"} /> :
        <ul className="divide-y divide-(--color-border)">
          {matches.map(group => <li className="flex flex-wrap items-center gap-3 px-3 py-4" key={group.id}>
            <span className="min-w-0 flex-1 basis-52 wrap-anywhere">{group.displayName}</span>
            <span className="text-(--color-text-secondary)">{group.members.length}人</span>
            <span>{group.role === "admin" ? "管理者" : "メンバー"}</span>
            <Button size="sm" label="権限を変更" variant="secondary" onClick={() => edit(group)} />
          </li>)}
        </ul>}
    </Card>
    {!!matches.length && <p className="text-sm text-(--color-text-secondary)">管理者グループのユーザーには、この組織の管理者ロールが付与されます。</p>}
  </>;
}

function ConnectionPanel({ org, tab }: { org: Organization; tab: string }) {
  const [dialog, setDialog] = useState<keyof typeof titles>();
  const [group, setGroup] = useState<Group>();
  const [certificate, setCertificate] = useState("");
  const [secret, setSecret] = useState("");
  const path = "/directory/" + org.id;
  const client = useQueryClient();
  const toast = useToast();
  const connection = useQuery({ queryKey: [path], queryFn: () => environmentApi<Directory>(path), retry: false });
  const { data, isPending } = connection;
  function close() {
    setSecret("");
    setCertificate("");
    setDialog(undefined);
  }
  const save = useMutation({
    mutationFn: ({ action, body }: { action: string; body: object }) =>
      environmentApi<{ token?: string }>(path + "/" + action, "POST", body),
    gcTime: 0,
    onSuccess(result) {
      close();
      if (result.token) { setSecret(result.token); setDialog("token"); }
      toast({ body: "設定を更新しました。" });
      void client.invalidateQueries({ queryKey: [path] });
      void client.invalidateQueries({ queryKey: ["admin-settings", "enterprise"] });
      void client.invalidateQueries({ queryKey: ["admin-audit"] });
      void client.invalidateQueries({ queryKey: ["customer-organizations"] });
      save.reset();
    },
    onError() { toast({ body: "保存できませんでした。入力内容と接続設定をご確認ください。" }); },
  });
  const row = "flex flex-wrap items-center justify-between gap-3 py-3";
  return <section className="space-y-5">
    {isPending ? <LoadingRows count={3} /> : !data ? <ListError query={connection} title="組織の設定を取得できません。管理者権限をご確認ください。" /> :
      <>
        {tab === "sso" ? <Card><div className="space-y-4">
          <div className={row}><Heading level={2}>Microsoft Entra ID（SAML） · {data.sso ? "有効" : data.tenant ? "無効" : "未設定"}</Heading>
            <div className="flex gap-2">
              {data.sso && <Button variant="secondary" label="無効化" onClick={() => setDialog("disable")} />}
              <Button variant="primary" label="設定" onClick={() => setDialog("sso")} />
            </div></div>
          <p className="text-sm">{data.origin ? "Entra IDで割り当てられたユーザーは、初回ログイン時にこの組織に参加します。" : "Directory Syncで同期された有効なユーザーが、勤務先のメールアドレスでログインできます。"}</p>
          <FormTextInput label="組織ID" value={org.id} isReadOnly />
          <FormTextInput label="Entity ID" value={data.entity} isReadOnly />
          <FormTextInput label="ACS URL" value={data.callback} isReadOnly />
        </div></Card> : tab === "directory" ? <>
          <Card><div className="space-y-3">
            <div className={row}><Heading level={2}>ディレクトリ同期（SCIM）</Heading>
              <div className="flex flex-wrap gap-2">
                {data.enabled && <Button variant="secondary" label="トークンを失効" onClick={() => setDialog("revoke")} />}
                <Button variant="primary" label={data.enabled ? "トークンを再発行" : "トークンを発行"} onClick={() => setDialog("issue")} />
              </div></div>
            <FormTextInput label="SCIMベースURL" value={data.url} isReadOnly />
            <p className="text-sm">Entra IDで同期対象のユーザーとグループを割り当て、ユーザーの objectId を externalId にマッピングしてください。</p>
            <p className="text-sm text-(--color-text-secondary)">{data.enabled ? "トークン発行済み" : "トークンなし"} · 最終更新 {data.lastSync ? new Date(data.lastSync).toLocaleString("ja-JP") : "同期履歴なし"}</p>
          </div></Card>
          <Heading level={2}>ユーザー（{data.users.length}）</Heading>
          <Card>{!data.users.length && <p className="text-sm">同期されたユーザーはいません。</p>}
            {data.users.map(u => <div className={row} key={u.id}><span className="wrap-anywhere">{u.name} {u.email}</span><StatusBadge label={u.active ? "有効" : "無効"} /></div>)}</Card>
        </> : <OrganizationGroups groups={data.groups} edit={selected => { setGroup(selected); setDialog("role"); }} />}
        {dialog && <ResourceDialog open width={540} showClose={!save.isPending} title={titles[dialog]} onClose={() => { if (!save.isPending) close(); }}>
          {dialog === "token" ? <div className="space-y-4"><p>この画面を閉じると再表示できません。Entra IDに保存してください。</p>
            <FormTextInput label="シークレットトークン" value={secret} isReadOnly />
            <Button label="閉じる" variant="secondary" onClick={close} /></div> :
            <form className="space-y-4" onSubmit={event => {
              event.preventDefault();
              const fields = new FormData(event.currentTarget);
              save.mutate({ action: dialog === "disable" ? "sso" : dialog,
                body: { tenant: data.tenant || fields.get("tenant"), certificate, enabled: dialog === "sso",
                  group: group?.id, role: group?.role === "admin" ? "member" : "admin" } });
            }}>
              {dialog === "sso" && <>
                <FormTextInput label="Entra テナントID（初回設定後は固定）" htmlName="tenant" initialValue={data.tenant ?? ""} isReadOnly={!!data.tenant} required />
                <TextArea label="SAML署名証明書（PEM）" rows={5} value={certificate} onChange={setCertificate} />
                <p>応答とアサーションの両方に署名し、Name IDを永続形式に設定してください。</p>
              </>}
              {dialog === "role" && <p className="wrap-anywhere">{group?.displayName} の所属ユーザーに「{group?.role === "admin" ? "メンバー" : "管理者"}」を割り当てます。ほかの管理者グループにも所属する場合は管理者が優先されます。</p>}
              {dialog === "disable" && <p>この組織のSSOを無効にします。</p>}
              {dialog === "issue" && <p>{data.enabled ? "現在のトークンはすぐに失効します。" : "この組織専用のトークンを発行します。"} 発行したトークンは一度だけ表示されます。</p>}
              {dialog === "revoke" && <p>同期を停止します。同期済みのアカウントと権限は維持されます。</p>}
              <DialogActions onClose={close} pending={save.isPending} submit={titles[dialog]}
                disabled={dialog === "sso" && !certificate.trim()} danger={dialog === "disable" || dialog === "revoke"} />
            </form>}
        </ResourceDialog>}
      </>}
  </section>;
}
