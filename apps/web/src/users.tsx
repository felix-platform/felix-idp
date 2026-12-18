import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { AccountAvatar } from "./account-avatar";
import { AccountDirectory, accountsKey, accountIdentity, accountLabel, providerLabels, type AccountDetail, type AccountPage } from "./account-directory";
import { UserEmails } from "./user-emails";
import { ScopedKeys } from "./scoped-api-keys";
import { AccountOrganizations } from "./account-organizations-dialog";
import { UserSessions } from "./user-sessions";
import { environmentApi } from "./admin-api";
import { FormTextInput } from "./form-text-input";
import { ListError } from "./list-controls";
import { ListTimestamp } from "./list-timestamp";
import { LoadingRows } from "./loading";
import { fetchOrganizationOptions, organizationOptionsKey } from "./organization-options";
import { ResourceEvents } from "./resource-events";
import { MetadataCard } from "./resource-metadata";
import { CopyValue, DetailCard, DetailHeader, DialogActions, DotStatus, Fields, ListHeader, ResourceDialog, ResourceSection, ResourceTabs } from "./resource-ui";
import { UserInvitations, useInvitationFilters } from "./user-invitations";

const accountActionText = {
  edit: { title: "ユーザーの詳細を編集", submit: "変更を保存", success: "ユーザーの詳細を更新しました。" },
  create: { title: "ユーザーを作成", submit: "ユーザーを作成", success: "ユーザーを作成しました。" },
  disable: { title: "アカウントの無効化", submit: "無効にする", success: "アカウントを無効化しました。" },
  enable: { title: "アカウントの有効化", submit: "有効にする", success: "アカウントを有効にしました。" },
  "revoke-sessions": { title: "有効なセッションを終了", submit: "すべて終了", success: "IdPのセッションを終了しました。" },
};

type Action = keyof typeof accountActionText;
const userTabs = { details: "詳細", sessions: "セッション", events: "イベント", emails: "Emails" };
const adminUserTabs = { ...userTabs, keys: "APIキー" };

function UserDetails({ detail, canManage, edit }: {
  detail: AccountDetail; canManage: boolean; edit: (action: Action) => void;
}) {
  const linked = detail.provider !== "password";
  const disabled = !!detail.disabledAt;
  return <div className="resource-stack">
    <DetailCard title="ユーザーの詳細" action={canManage && <Button size="sm" variant="secondary" label="詳細を編集" onClick={() => edit("edit")} />}>
      <Fields values={{ 名前: detail.name || "未設定",
        メールアドレス: detail.email && <CopyValue label="メールアドレス" value={detail.email} wrap />,
        状態: <DotStatus active={!disabled} />,
        作成日: detail.createdAt && <ListTimestamp value={detail.createdAt} format="inline" />, 外部ID: detail.externalId || "未設定",
        ...(linked && { プロフィール画像: detail.avatarUrl ? <AccountAvatar label={accountLabel(detail)} avatarUrl={detail.avatarUrl} /> : "未設定" }) }} />
    </DetailCard>
    <MetadataCard canManage={canManage} path={`/accounts/${encodeURIComponent(detail.id)}`} queryKey={accountsKey} metadata={detail.metadata} />
    <ResourceSection title="認証方式">
      <Card padding={0} className="resource-card">
        <Fields values={{ ログイン方式: providerLabels[detail.provider],
          ...(!linked && { パスワード: detail.hasPassword ? "設定済み" : "未設定" }),
          認証アプリ: detail.hasTotp ? "登録済み" : "未登録", パスキー: detail.hasPasskey ? "登録済み" : "未登録" }} />
      </Card>
    </ResourceSection>
    <AccountOrganizations account={detail} label={accountIdentity(detail)} canManage={canManage} />
    <ResourceSection title="接続済みアカウント">
      <Card padding={0} className="resource-card">
        {linked ? <Fields values={{ [providerLabels[detail.provider]]: detail.email || detail.id }} /> : <p>接続済みのアカウントはありません。</p>}
      </Card>
    </ResourceSection>
    {canManage && <ResourceSection title={disabled ? "アクセスの再開" : "危険な操作"}>
      <DetailCard title={disabled ? "ユーザーを有効化" : "ユーザーを無効化"} danger={!disabled}
        action={!(disabled && detail.directoryManaged) && <Button size="sm" variant={disabled ? "secondary" : "destructive"}
          label={disabled ? "有効化" : "無効化"} onClick={() => edit(disabled ? "enable" : "disable")} />}>
        <p>{disabled ? detail.directoryManaged ? "ディレクトリ側で有効化してください。" : "このユーザーのサインインを再開します。"
          : "このユーザーのサインインを停止し、IdPのセッションをすべて終了します。"}</p>
      </DetailCard>
    </ResourceSection>}
  </div>;
}

export function UsersSection({ canManage }: { canManage: boolean }) {
  const query = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();
  const { user, tab, organization } = useSearch({ from: "/" });
  const invitations = useInvitationFilters();
  const [action, setAction] = useState<Action>();
  const [sessionPage, setSessionPage] = useState(1);
  const withSessions = tab === "sessions";
  const profile = useQuery({
    queryKey: [...accountsKey, "detail", user, canManage, withSessions ? sessionPage : null], enabled: Boolean(user), retry: false,
    queryFn: () => environmentApi<AccountPage<AccountDetail>>("/accounts?" + new URLSearchParams({ subject: user!, ...(withSessions && { sessionPage: String(sessionPage) }) })),
  });
  const detail = profile.isSuccess ? profile.data.accounts.find(account => account.id === user) : undefined;
  const orgs = useQuery({
    queryKey: organizationOptionsKey, queryFn: fetchOrganizationOptions, enabled: !user && tab !== "invitations", retry: false,
  });
  const save = useMutation({
    mutationFn: async ({ action, values }: { action: Action; values: FormData }) => {
      if (action === "create") return environmentApi<{ id: string }>("/accounts", "POST", Object.fromEntries(values));
      if (!detail || detail.id !== user) throw new Error("対象のユーザーを確認できませんでした。");
      const path = "/accounts/" + encodeURIComponent(detail.id);
      if (action === "edit") await environmentApi(path, "PATCH", Object.fromEntries(values));
      else await environmentApi(path + "/" + action, "POST");
    },
    async onSuccess(created, { action }) {
      toast({ body: accountActionText[action].success });
      setAction(undefined);
      void query.invalidateQueries({ queryKey: ["admin-audit"] });
      await query.invalidateQueries({ queryKey: accountsKey });
      if (created) void navigate({ to: "/", search: { section: "users", user: created.id } });
    },
  });
  function close() { if (!save.isPending) setAction(undefined); }
  function open(action: Action) { save.reset(); setAction(action); }
  function header(button: ReactNode) {
    return <>
      <ListHeader title="ユーザー" description="この環境のすべてのアプリケーションでユーザーを共有します。" action={canManage && button} />
      <ResourceTabs label="ユーザー管理" tabs={{ users: "ユーザー", invitations: "招待" }} current={tab === "invitations" ? tab : "users"}
        destination={key => ({ section: "users", organization, tab: key === "users" ? undefined : key })} />
    </>;
  }
  const tabs = canManage ? adminUserTabs : userTabs;
  const current = tab && Object.hasOwn(tabs, tab) ? tab : "details";
  const description = action && detail && action !== "edit" && action !== "create" ?
    accountIdentity(detail) + { disable: " のサインインを停止し、すべてのIdPセッションを終了します。",
      enable: " のサインインを再開します。", "revoke-sessions": " のすべてのIdPセッションを終了します。" }[action] : undefined;
  const optionsError = orgs.isError && <ListError query={orgs} title="組織の一覧を読み込めませんでした。" />;
  return <section aria-label="ユーザー">
    {user ? profile.isPending ? <LoadingRows /> : profile.isError ? <ListError query={profile} title="ユーザーを取得できませんでした。" />
      : !detail ? <EmptyState title="ユーザーが見つかりません。" /> : <>
        <DetailHeader parent="ユーザー" back={{ section: "users", organization }} name={detail.name || accountLabel(detail)}
          id={user} idLabel="ユーザーID" subtitle={<>{detail.name && detail.email && <CopyValue label="メールアドレス" value={detail.email} wrap />} {providerLabels[detail.provider]}</>}
          avatar={<AccountAvatar label={detail.name || accountLabel(detail)} avatarUrl={detail.avatarUrl} size={60} />} />
        <ResourceTabs label="ユーザー詳細" tabs={tabs} current={current}
          destination={key => ({ section: "users", organization, user, tab: key === "details" ? undefined : key })} />
        {current === "sessions" ? <UserSessions sessions={profile.data.sessions} hasMore={profile.data.hasMoreSessions} page={sessionPage}
            onPageChange={setSessionPage} revoke={canManage && !detail.disabledAt ? () => open("revoke-sessions") : undefined} />
          : current === "keys" ? <ScopedKeys owner={{ account: detail }} canManage={canManage} />
          : current === "emails" ? <UserEmails key={user} subject={user} />
          : current === "events" ? <ResourceEvents subject={user} />
          : <UserDetails detail={detail} canManage={canManage} edit={open} />}
      </> : tab === "invitations" ? <UserInvitations filters={invitations} canManage={canManage} renderHeader={header} /> :
      <>
        {header(<Button label="ユーザーを作成" aria-haspopup="dialog" variant="primary" className="resource-primary" size="sm" onClick={() => open("create")} />)}
        {optionsError}
      </>}
    {tab !== "invitations" && <AccountDirectory canManage={canManage} options={orgs.data} />}
    {action && canManage && (action === "create" ? !user : !!detail) && <UserAction key={action} action={action} detail={action === "edit" ? detail : undefined}
      description={description} close={close} pending={save.isPending} error={save.error}
      onSubmit={values => save.mutate({ action, values })} />}
  </section>;
}

function UserAction({ action, detail, description, close, pending, error, onSubmit }: {
  action: Action; detail?: AccountDetail; description?: string; close: () => void; pending: boolean;
  error: Error | null; onSubmit: (values: FormData) => void;
}) {
  const [firstName, setFirstName] = useState(detail?.firstName ?? "");
  const [lastName, setLastName] = useState(detail?.lastName ?? "");
  const [externalId, setExternalId] = useState(detail?.externalId ?? "");
  const [email, setEmail] = useState("");
  const unchanged = action === "edit" && firstName.trim() === (detail?.firstName ?? "")
    && lastName.trim() === (detail?.lastName ?? "") && externalId.trim() === (detail?.externalId ?? "");
  const invalid = (action === "edit" && !detail) || unchanged || (action === "create" && !email.trim());
  return <ResourceDialog open title={accountActionText[action].title} description={description} width={540} onClose={close} showClose={!pending}>
    <form onSubmit={event => {
      event.preventDefault();
      if (!pending && !invalid) onSubmit(new FormData(event.currentTarget));
    }}>
      <fieldset className="space-y-4" disabled={pending}>
        {(action === "create" || detail) && <>
          {detail?.email && <FormTextInput label="メールアドレス" value={detail.email} isReadOnly />}
          <div className={detail ? "grid gap-4" : "grid gap-4 sm:grid-cols-2"}>
            <FormTextInput label="名" htmlName="firstName" value={firstName} onChange={setFirstName} placeholder="太郎（任意）" maxLength={100} />
            <FormTextInput label="姓" htmlName="lastName" value={lastName} onChange={setLastName} placeholder="山田（任意）" maxLength={100} />
          </div>
          {action === "create" && <FormTextInput label="メールアドレス" placeholder="taro@example.com" type="email" htmlName="email"
            value={email} onChange={setEmail} required maxLength={254} />}
          <FormTextInput label="外部ID" htmlName="externalId" placeholder="ユーザーID（任意）" value={externalId} onChange={setExternalId}
            description="自社システムのユーザーと紐づけるための識別子です。" maxLength={64} />
        </>}
        {error && <Banner status="error" role="alert" title={error.message} />}
      </fieldset>
      <DialogActions onClose={close} pending={pending} danger={action === "disable" || action === "revoke-sessions"} disabled={invalid}
        submit={accountActionText[action].submit} />
    </form>
  </ResourceDialog>;
}
