import { useToast } from "@astryxdesign/core/Toast";
import { Card } from "@astryxdesign/core/Card";
import { Banner } from "@astryxdesign/core/Banner";
import { Heading } from "@astryxdesign/core/Heading";
import { AccessPolicy } from "./organizations";
import { StatusBadge, type StatusLabel } from "./status-badge";
import { LoadingRows } from "./loading";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { ActionDialog } from "./action-dialog";
import { FormTextInput } from "./form-text-input";
import { TextArea } from "@astryxdesign/core/TextArea";
import { Link, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { Building2, LockKeyhole, Mail, UsersRound } from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, environmentApi } from "./admin-api";
import awsIcon from "./email-provider-icons/aws.svg";
import cloudflareIcon from "./email-provider-icons/cloudflare.svg";
import resendIcon from "./email-provider-icons/resend.svg";
import sendGridIcon from "./email-provider-icons/sendgrid.png";
import googleIcon from "./google-logo.png";
import microsoftIcon from "./microsoft-logo.png";


type Method = {
  id: "email" | "password" | "dashboard-saml" | "dashboard-password" | "dashboard-microsoft" | "dashboard-google" | "microsoft" | "google";
  enabled: boolean;
  clientId: string;
  tenantId: string;
  hasSecret: boolean;
  callbackUrl: string | null;
};

const methodsKey = ["admin-settings", "methods"];
const environmentMethodsKey = [...methodsKey, "environment"];
const titles: Record<Method["id"], string> = {
  email: "メールの確認コード",
  password: "接続アプリのパスワード",
  "dashboard-saml": "SSO",
  "dashboard-password": "パスワード",
  "dashboard-microsoft": "Microsoft",
  "dashboard-google": "Google",
  microsoft: "Microsoft",
  google: "Google",
};
const providerIcons = {
  microsoft: <img src={microsoftIcon} alt="" width={20} height={20} className="size-5 object-contain" />,
  google: <img src={googleIcon} alt="" width={20} height={20} className="size-5 object-contain" />,
  saml: <Building2 size={20} />,
  scim: <UsersRound size={20} />,
};
const methodIcons: Record<Method["id"], ReactNode> = {
  email: <Mail size={20} />,
  password: <LockKeyhole size={20} />,
  microsoft: providerIcons.microsoft,
  google: providerIcons.google,
  "dashboard-saml": providerIcons.saml,
  "dashboard-password": <LockKeyhole size={20} />,
  "dashboard-microsoft": providerIcons.microsoft,
  "dashboard-google": providerIcons.google,
};
const methodDescriptions: Record<Method["id"], string> = {
  email: "接続アプリに、メールで受け取る確認コードでログインします。",
  password: "接続アプリに、メールアドレスとパスワードでログインします。",
  "dashboard-saml": "Microsoft Entra ID（SAML）を連携した管理メンバーが利用できます。",
  "dashboard-password": "管理画面に、メールアドレスとパスワードでログインします。",
  "dashboard-microsoft": "連携済みのMicrosoft Entraアカウントで管理画面にログインします。",
  "dashboard-google": "連携済みのGoogleアカウントで管理画面にログインします。",
  microsoft: "Microsoft Entra IDの職場または学校アカウントでログインします。",
  google: "Googleアカウントでログインします。",
};
const formText = (data: FormData, key: string) => String(data.get(key) ?? "").trim();
const buttonPrimary = "bg-(--color-text-accent) text-(--color-background-body) hover:bg-(--color-text-accent)/90";
const titleClass = "break-words text-2xl font-semibold tracking-tight text-(--color-text-primary)";
const descriptionClass = "text-sm leading-relaxed text-(--color-text-secondary)";
function FormCheckbox({ label, initialValue, htmlName }: { label: string; initialValue: boolean; htmlName: string }) {
  const [enabled, setEnabled] = useState(initialValue);
  return <CheckboxInput htmlName={htmlName} label={label} value={enabled} onChange={setEnabled} />;
}

function Status({ error }: { error?: Error | null }) {
  return error
    ? <Banner status="error" role="alert" title={error.message} />
    : null;
}

function SettingsPanel({ children }: { children: ReactNode }) {
  return <Card padding={0} className="divide-y divide-(--color-border)">{children}</Card>;
}

const readOnlyColumns = "sm:grid-cols-[minmax(0,1fr)_6rem]";
const statusColumns = "sm:grid-cols-[minmax(0,1fr)_6rem_5rem]";

const dashboardColumns = "sm:grid-cols-[minmax(0,65fr)_minmax(4rem,20fr)_minmax(4rem,15fr)]";

function SettingRow({ title, description, icon, value, action, statusRow = false }: {
  title: string;
  description?: string;
  icon?: ReactNode;
  value?: ReactNode;
  action?: ReactNode;
  statusRow?: boolean | "dashboard";
}) {
  const columns = !statusRow ? "sm:grid-cols-[minmax(9rem,1fr)_minmax(0,1.45fr)_auto]"
    : !action ? readOnlyColumns : statusRow === "dashboard" ? dashboardColumns : statusColumns;
  return (
    <div className={`grid items-start gap-3 px-4 py-4 sm:items-center sm:px-5 ${columns}`}>
      <div className="flex min-w-0 items-center gap-3">
        {icon && <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-lg bg-(--color-overlay-hover)">
          {icon}
        </span>}
        <div className="min-w-0 space-y-1">
          <Heading level={statusRow === "dashboard" ? 3 : 2} className="text-sm font-semibold text-(--color-text-primary)">{title}</Heading>
          {description && <p className={descriptionClass}>{description}</p>}
        </div>
      </div>
      <div className="min-w-0">{value}</div>
      {action && <div className="justify-self-start sm:justify-self-end">{action}</div>}
    </div>
  );
}


function SettingsLink({ search, active, children }: {
  search: { section: "authentication"; tab: "methods" | "providers" };
  active: boolean;
  children: ReactNode;
}) {
  return <Link to="/" search={search} aria-current={active ? "page" : undefined}
    className={`-mb-px inline-flex min-h-11 items-center border-b-2 px-1 text-sm font-medium focus-visible:outline-2 focus-visible:-outline-offset-2 ${active
      ? "border-(--color-text-accent) text-(--color-text-accent)" : "border-transparent text-(--color-text-secondary) hover:text-(--color-text-primary)"}`}>{children}</Link>;
}

export function useLoginMethods() {
  return useQuery({ queryKey: methodsKey, queryFn: () => api<Method[]>("/methods"), retry: false });
}

type IpPolicy = { networks: string[]; currentIp: string | null };

function IpRestriction({ scope }: { scope: "admin" | "app" }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const cache = useQueryClient();
  const path = `/team/ip-allowlist/${scope}`;
  const queryKey = ["ip-allowlist", scope];
  const policy = useQuery({ queryKey, queryFn: () => api<IpPolicy>(path), retry: false });
  const save = useMutation({
    mutationFn: (networks: string[]) => api<IpPolicy>(path, "PUT", { networks }),
    onSuccess(data) {
      cache.setQueryData(queryKey, data);
      setOpen(false);
    },
  });
  if (policy.isPending) return <LoadingRows count={1} />;
  if (!policy.data) return <Status error={policy.error} />;
  const { networks, currentIp } = policy.data;
  const description = scope === "admin"
    ? "管理画面にアクセスできる接続元を制限します。現在のIPアドレスを含めてください。"
    : "このIdPの全接続アプリで、ログイン・SSO・招待の承諾を許可する接続元を制限します。";
  return <SettingsPanel>
    <SettingRow statusRow={scope === "admin" ? "dashboard" : true} title="IPアドレス制限" description={description}
      value={<StatusBadge label={networks.length ? "有効" : "無効"} />}
      action={<Button type="button" variant="secondary" size="sm" label="設定" aria-label="IPアドレス制限の設定"
        onClick={() => { save.reset(); setDraft(networks.join("\n")); setOpen(true); }} />} />
    <ActionDialog open={open} title="IPアドレス制限" description={description} width={560}
      onClose={() => { if (!save.isPending) setOpen(false); }}>
      <form className="space-y-4 p-5" onSubmit={event => {
        event.preventDefault();
        save.mutate(draft.split("\n").map(line => line.trim()).filter(Boolean));
      }}>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>現在のIPアドレス　{currentIp ?? "取得できません"}</span>
          {currentIp && <Button type="button" size="sm" variant="secondary" label="現在のIPを追加"
            isDisabled={save.isPending || draft.split("\n").some(line => line.trim() === currentIp)}
            onClick={() => setDraft([draft.trim(), currentIp].filter(Boolean).join("\n"))} />}
        </div>
        <TextArea label="許可するIPアドレス・CIDR" value={draft} onChange={setDraft} rows={5}
          placeholder={"192.0.2.10\n2001:db8::/48"} />
        <p className={descriptionClass}>IPv4・IPv6 を1行に1件、最大50件まで入力できます。空欄で保存すると制限を解除します。</p>
        <Status error={save.error} />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" label="キャンセル" isDisabled={save.isPending} onClick={() => setOpen(false)} />
          <Button type="submit" variant="primary" label={networks.length && !draft.trim() ? "制限を解除" : "保存する"} isDisabled={save.isPending} />
        </div>
      </form>
    </ActionDialog>
  </SettingsPanel>;
}

export function DashboardLoginSettings({ canManage }: { canManage: boolean }) {
  const methods = useLoginMethods();
  return <>
    <section aria-labelledby="dashboard-methods-title" className="space-y-3">
      <Heading level={2} id="dashboard-methods-title" className="text-lg font-semibold">ログイン方式</Heading>
      {methods.isPending ? <LoadingRows count={4} /> : <Status error={methods.error} />}
      {methods.data && <SettingsPanel>
        <div className={`hidden gap-3 bg-(--color-background-card) px-5 py-3 text-sm font-medium text-(--color-text-secondary) sm:grid ${canManage ? dashboardColumns : readOnlyColumns}`}>
          <span>方式</span><span>状態</span>{canManage && <span className="text-right">操作</span>}
        </div>
        {methods.data.filter(method => method.id.startsWith("dashboard-"))
          .map(method => <LoginMethod key={method.id} method={method} canManage={canManage} />)}
      </SettingsPanel>}
    </section>
    {canManage && <section aria-labelledby="dashboard-access-title" className="space-y-3">
      <Heading level={2} id="dashboard-access-title" className="text-lg font-semibold">アクセス制限</Heading>
      <IpRestriction scope="admin" />
    </section>}
  </>;
}

export function LoginSettings({ canManage }: { canManage: boolean }) {
  const { tab } = useSearch({ from: "/" });
  const providerTab = tab === "providers";
  const methods = useQuery({ queryKey: environmentMethodsKey, queryFn: () => environmentApi<Method[]>("/methods"), retry: false });
  return (
    <section aria-labelledby="login-heading" className="space-y-5">
      <div className="space-y-1">
        <Heading level={1} id="login-heading" className={titleClass}>認証</Heading>
        <p className={descriptionClass}>接続アプリのログイン方式と、選択中の環境の外部連携を{canManage ? "設定します" : "確認できます"}。</p>
      </div>
      <nav aria-label="認証設定" className="flex flex-wrap gap-4 border-b border-(--color-border)">
        <SettingsLink search={{ section: "authentication", tab: "methods" }} active={!providerTab}>ログイン方式</SettingsLink>
        <SettingsLink search={{ section: "authentication", tab: "providers" }} active={providerTab}>外部プロバイダー</SettingsLink>
      </nav>
      {methods.isPending ? <LoadingRows count={3} /> : <Status error={methods.error} />}
      {!methods.isPending && (methods.data || providerTab) && <SettingsPanel>
        {methods.data?.filter(method => Boolean(method.callbackUrl) === providerTab)
          .map(method => <LoginMethod key={method.id} method={method} canManage={canManage} />)}

      </SettingsPanel>}
      {canManage && !providerTab && <><IpRestriction scope="app" /><AccessPolicy id="all" name="全接続アプリ" /></>}
    </section>
  );
}

type Connection = {
  enabled: boolean; custom: boolean; version: string; tenant: string; sharedTenant: string;
  callback: string; entity: string; fingerprint: string; expiry: string;
};
type SamlActions = { close(): void; pending: boolean; error: Error | null; submit(data: object): void };

function TeamSaml(props: SamlActions) {
  const result = useQuery({ queryKey: ["team-saml"], queryFn: () => api<Connection>("/team/saml"),
    gcTime: 0, retry: false, refetchOnWindowFocus: false });
  if (result.isPending) return <LoadingRows count={4} />;
  if (result.error) return <Status error={result.error} />;
  return <SamlEditor initial={result.data} {...props} />;
}

function SamlEditor({ initial, pending, error, close, submit }: SamlActions & { initial: Connection }) {
  const [enabled, setEnabled] = useState(initial.enabled);
  const [custom, setCustom] = useState(initial.custom);
  const [draft, setDraft] = useState(initial.tenant);
  const [pem, setPem] = useState("");
  const tenant = custom ? draft.trim().toLowerCase() : initial.sharedTenant;
  const unchanged = initial.custom === custom && initial.tenant === tenant && !(custom && pem.trim());
  return <>
    <div className="max-h-[55dvh] space-y-5 overflow-y-auto px-6">
      <CheckboxInput label="ログインを有効にする" value={enabled} onChange={setEnabled} />
      <div className="space-y-3">
        <h3 className="font-semibold">1. Entra のエンタープライズ アプリに登録</h3>
        <FormTextInput label="識別子（Entity ID）" isReadOnly value={initial.entity} />
        <FormTextInput label="応答 URL（ACS）" isReadOnly value={initial.callback} />
      </div>
      <div className="space-y-3">
        <h3 className="font-semibold">2. 接続情報</h3>
        <CheckboxInput label="管理画面専用の設定を使う" value={custom} onChange={setCustom} />
        <p className="text-sm text-secondary">{custom ? "応答とアサーションの両方に署名してください。" : "接続アプリと共用の設定を参照します。専用設定は保存時に解除されます。"}</p>
        <FormTextInput label="テナントID" isReadOnly={!custom} value={custom ? draft : tenant} onChange={setDraft} maxLength={36} />
        <FormTextInput label="ログイン URL（自動設定）" isReadOnly value={"https://login.microsoftonline.com/" + tenant + "/saml2"} />
        <FormTextInput label="Entra 識別子（自動設定）" isReadOnly value={"https://sts.windows.net/" + tenant + "/"} />
        {custom && <TextArea label="SAML 署名証明書（PEM）" rows={4} value={pem} onChange={setPem}
          placeholder={initial.custom && tenant === initial.tenant ? "空欄で登録済みの証明書を維持" : "-----BEGIN CERTIFICATE-----"} />}
        {unchanged && <div className="space-y-1 text-sm">
          <p>署名証明書の有効期限　{new Date(initial.expiry).toLocaleString("ja-JP")}</p>
          <p className="break-all font-mono text-xs">SHA-256　{initial.fingerprint}</p>
        </div>}
      </div>
      <form action="/admin/api/team/saml/test" method="post" target="_blank" rel="noopener">
        <Button type="submit" variant="secondary" label="接続をテスト（別タブ）" isDisabled={!enabled || !initial.enabled || !unchanged || pending} />
        {!unchanged && <p className="mt-2 text-sm">保存後に有効な接続をテストできます。</p>}
      </form>
    </div>
    <div className="px-6"><Status error={error} /></div>
    <div className="idp-dialog-actions">
      <Button type="button" variant="secondary" label="キャンセル" onClick={close} isDisabled={pending} />
      <Button type="button" variant="primary" label="保存する" isDisabled={pending}
        onClick={() => submit({ enabled, custom, tenant, pem: custom ? pem : "", version: initial.version })} />
    </div>
  </>;
}

function LoginMethod({ method, canManage }: { method: Method; canManage: boolean }) {
  return <SettingRow statusRow={method.id.startsWith("dashboard-") ? "dashboard" : true}
    title={titles[method.id]} description={methodDescriptions[method.id]} icon={methodIcons[method.id]}
    value={<StatusBadge label={method.enabled ? "有効" : "無効"} />}
    action={canManage && <LoginMethodSettings method={method} />} />;
}

function LoginMethodSettings({ method }: { method: Method }) {
  const query = useQueryClient();
  const dashboard = method.id.startsWith("dashboard-");
  const title = titles[method.id];
  const description = methodDescriptions[method.id];
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const toast = useToast();
  const save = useMutation({
    gcTime: 0,
    mutationFn: (data: object) => method.id === "dashboard-saml" ? api("/team/saml", "PUT", data) : (dashboard ? api : environmentApi)(`/methods/${method.id}`, "PUT", data),
    async onSuccess() {
      await Promise.all([
        query.invalidateQueries({ queryKey: methodsKey }),
        query.invalidateQueries({ queryKey: ["admin-login-methods"] }),
      ]);
      setOpen(false);
      toast({ body: "ログイン設定を保存しました。" });
      save.reset();
    },
  });

  function close() {
    if (save.isPending) return;
    setOpen(false);
    save.reset();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (save.isPending) return;
    const data = new FormData(event.currentTarget);
    save.mutate({ enabled: data.get("enabled") === "on", clientId: formText(data, "clientId"),
      tenantId: formText(data, "tenantId"), clientSecret: formText(data, "clientSecret") });
    const secretInput = event.currentTarget.elements.namedItem("clientSecret");
    if (!dashboard && secretInput instanceof HTMLInputElement) secretInput.value = "";
  }

  const fields = <>
    <FormCheckbox htmlName="enabled" label="ログインを有効にする" initialValue={method.enabled} />
    {method.callbackUrl && <>
      <FormTextInput label="コールバックURL" isReadOnly value={method.callbackUrl} containerClassName="w-full font-mono" />
      {(method.id === "microsoft" || method.id === "dashboard-microsoft") && <FormTextInput label="テナントID" htmlName="tenantId" initialValue={method.tenantId} maxLength={36} />}
      <FormTextInput label="クライアントID" htmlName="clientId" initialValue={method.clientId} maxLength={320} />
      <FormTextInput
        label="クライアントシークレット"
        htmlName="clientSecret"
        type="password"
        autoComplete="new-password"
        maxLength={1000}
        placeholder={method.hasSecret ? "登録済み。変更するときに入力" : "プロバイダーで発行したシークレット"}
      />
    </>}
  </>;

  return <>
    <Button ref={trigger} type="button" size="sm" variant="secondary" label="設定"
      aria-haspopup="dialog" aria-label={`${title}の設定`} onClick={() => setOpen(true)} />
    <ActionDialog open={open} title={`${title}の設定`} description={description} width={method.id === "dashboard-saml" ? 660 : 560}
      onClose={close} showClose={!save.isPending} returnTo={trigger}>
      {open && (method.id === "dashboard-saml"
        ? <TeamSaml close={close} pending={save.isPending} error={save.error} submit={data => save.mutate(data)} />
        : <form onSubmit={submit}>
        <fieldset className="space-y-4 px-6" disabled={save.isPending}>
          {fields}
          <Status error={save.error} />
        </fieldset>
        <div className="idp-dialog-actions">
          <Button type="button" variant="secondary" label="キャンセル" onClick={close} isDisabled={save.isPending} />
          <Button type="submit" variant="primary" label={save.isPending ? "保存中…" : "保存する"} isDisabled={save.isPending} />
        </div>
      </form>)}
    </ActionDialog>
  </>;
}

type Smtp = { host: string; port: number; username: string; from: string; hasPassword: boolean };
const smtpKey = ["admin-settings", "smtp"];
const emailProvidersKey = ["admin-settings", "email-providers"];
const namedEmailProviders = {
  ses: { name: "Amazon SES", description: "リージョンごとのSMTP認証情報を使用します。", credentialLabel: "SMTPパスワード", icon: awsIcon },
  cloudflare: { name: "Cloudflare", description: "Cloudflare Email Sendingを使用します。", credentialLabel: "APIトークン", icon: cloudflareIcon },
  resend: { name: "Resend", description: "Resendで認証したドメインから送信します。", credentialLabel: "APIキー", icon: resendIcon },
  sendgrid: { name: "SendGrid", description: "SendGridで認証した送信元を使用します。", credentialLabel: "APIキー", icon: sendGridIcon },
};
type EmailProviderId = keyof typeof namedEmailProviders;
type EmailSender = EmailProviderId | "smtp" | "graph";
type EmailProviderProfile = {
  id: EmailProviderId;
  from: string;
  region?: string | null;
  username?: string | null;
  accountId?: string | null;
  saved: boolean;
};
type EmailProviders = {
  selected: EmailProviderId | null;
  active: EmailSender | null;
  fallback: EmailSender | null;
  profiles: EmailProviderProfile[];
};
const emailSenderName = (id: EmailSender) =>
  id === "smtp" ? "SMTP" : id === "graph" ? "Microsoft Graph" : namedEmailProviders[id].name;
const testSent = "ログイン中の管理者のメールアドレスへのテスト送信が受け付けられました。";
const sendTest = (id?: EmailProviderId) => environmentApi("/email-providers/test", "POST", id ? { id } : {});

function EmailProviderDialog({ title, description, icon, status, children }: {
  title: string;
  description: string;
  icon: ReactNode;
  status: StatusLabel;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  return <>
    <SettingRow title={title} description={description} icon={icon}
      value={<StatusBadge label={status} />}
      action={<Button ref={trigger} type="button" size="sm" variant="secondary"
        aria-haspopup="dialog" aria-label={`${title}の設定`} label="設定" onClick={() => setOpen(true)} />} />
    <ActionDialog open={open} title={`${title}の設定`} description={description} width={560}
      onClose={() => setOpen(false)} returnTo={trigger}>
      {open && <div className="px-6 pb-6">{children}</div>}
    </ActionDialog>
  </>;
}

function EmailSettingsLoadStatus({ label, error, pending, retry }: {
  label: string;
  error: Error | null;
  pending: boolean;
  retry: () => void;
}) {
  if (pending) return <LoadingRows count={1} />;
  if (!error) return null;
  return <div className="flex flex-wrap items-center gap-2">
    <Status error={new Error(`${label}を読み込めませんでした。`)} />
    <Button type="button" size="sm" variant="secondary" aria-label={`${label}を再読み込み`}
      label="再読み込み" onClick={retry} />
  </div>;
}

function NamedEmailProviderForm({ id, profile, selected }: {
  id: EmailProviderId;
  profile?: EmailProviderProfile;
  selected: boolean;
}) {
  const query = useQueryClient();
  const provider = namedEmailProviders[id];
  const [credential, setCredential] = useState("");
  const toast = useToast();
  const save = useMutation({
    gcTime: 0,
    mutationFn: (values: object) => environmentApi(`/email-providers/${id}`, "PUT", values),
    async onSuccess() {
      await query.invalidateQueries({ queryKey: emailProvidersKey });
      toast({ body: "プロバイダー設定を保存しました。" });
      save.reset();
    },
  });
  const test = useMutation({
    mutationFn: () => sendTest(id),
    onSuccess: () => { toast({ body: testSent }); },
  });
  const select = useMutation({
    mutationFn: () => environmentApi("/email-providers/active", "PUT", { id }),
    async onSuccess() {
      await query.invalidateQueries({ queryKey: emailProvidersKey });
      void query.invalidateQueries({ queryKey: ["admin-login-methods"] });
      toast({ body: `${provider.name}を使用するように変更しました。` });
    },
  });

  function resetFeedback() {
    save.reset();
    test.reset();
    select.reset();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    resetFeedback();
    const fields = new FormData(event.currentTarget);
    save.mutate({
      from: formText(fields, "from"), region: formText(fields, "region"),
      username: formText(fields, "username"), accountId: formText(fields, "accountId"), credential,
    });
    setCredential("");
  }

  const pending = save.isPending || test.isPending || select.isPending;
  return (
    <form className="space-y-4" onSubmit={submit}>
      <FormTextInput label="送信元メールアドレス" htmlName="from" type="email" required maxLength={254} initialValue={profile?.from} />
      {id === "ses" && <>
        <FormTextInput label="AWSリージョン" htmlName="region" required maxLength={40}
          initialValue={profile?.region ?? ""} placeholder="ap-northeast-1" />
        <FormTextInput label="SMTPユーザー名" htmlName="username" autoComplete="off" required
          maxLength={320} initialValue={profile?.username ?? ""} />
      </>}
      {id === "cloudflare" && <FormTextInput label="CloudflareアカウントID" htmlName="accountId" autoComplete="off"
        required pattern="[A-Fa-f0-9]{32}" maxLength={32} initialValue={profile?.accountId ?? ""} />}
      <FormTextInput label={provider.credentialLabel} htmlName="credential" type="password" autoComplete="new-password"
        required={!profile} maxLength={1000} value={credential} onChange={setCredential}
        placeholder={profile ? "登録済み。変更するときに入力" : undefined} />
      <Status error={save.error || test.error || select.error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="primary" className={buttonPrimary} isDisabled={pending} label="保存" />
        {profile && <Button type="button" variant="secondary" isDisabled={pending}
          onClick={() => { resetFeedback(); test.mutate(); }} label="この設定でテスト送信" />}
        {profile?.saved && !selected && <Button type="button" variant="secondary" isDisabled={pending}
          onClick={() => { resetFeedback(); select.mutate(); }} label="この設定を使用する" />}
      </div>
    </form>
  );
}

export function MailSettings() {
  const query = useQueryClient();
  const toast = useToast();
  const providers = useQuery({
    queryKey: emailProvidersKey, queryFn: () => environmentApi<EmailProviders>("/email-providers"), retry: false,
  });
  const test = useMutation({ mutationFn: () => sendTest(), onSuccess: () => { toast({ body: testSent }); } });
  const restore = useMutation({
    mutationFn: () => environmentApi("/email-providers/active", "PUT", { id: null }),
    onSuccess: () => query.invalidateQueries({ queryKey: emailProvidersKey }),
  });
  const graph = useQuery({ queryKey: graphMailKey, queryFn: () => environmentApi<GraphMail>("/graph-mail"), retry: false });
  const smtp = useQuery({ queryKey: smtpKey, queryFn: () => environmentApi<Smtp>("/smtp"), retry: false });
  const save = useMutation({
    gcTime: 0,
    mutationFn: (data: object) => environmentApi("/smtp", "PUT", data),
    onSuccess() {
      toast({ body: "メール送信設定を保存しました。" });
      void query.invalidateQueries({ queryKey: smtpKey });
      void query.invalidateQueries({ queryKey: emailProvidersKey });
      void query.invalidateQueries({ queryKey: ["admin-login-methods"] });
      save.reset();
    },
  });
  const check = useMutation({
    mutationFn: () => environmentApi("/smtp/check", "POST"),
    onSuccess: () => { toast({ body: "SMTPへの接続と認証に成功しました。" }); },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    check.reset();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const port = formText(fields, "port");
    const portNumber = Number(port);
    if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
      const input = form.elements.namedItem("port");
      if (input instanceof HTMLInputElement) {
        input.setCustomValidity("ポートは1から65535の整数で入力してください。");
        input.reportValidity();
      }
      return;
    }
    save.mutate({
      host: formText(fields, "host"), port, username: formText(fields, "username"),
      password: String(fields.get("password") ?? ""), from: formText(fields, "from"),
    });
    const password = event.currentTarget.elements.namedItem("password");
    if (password instanceof HTMLInputElement) password.value = "";
  }

  const loading = providers.isPending || smtp.isPending || graph.isPending;
  const active = providers.data?.active;
  const pending = save.isPending || check.isPending;
  return (
    <section aria-labelledby="mail-heading" className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <Heading level={1} id="mail-heading" className={titleClass}>Emails</Heading>
          <p className={descriptionClass}>ログイン確認コードなどの送信元を設定します。</p>
        </div>
        <Button type="button" variant="secondary" isDisabled={loading || !active || test.isPending || restore.isPending}
          onClick={() => { restore.reset(); test.mutate(); }} label="テスト送信" />
      </div>
      {loading ? <LoadingRows count={Object.keys(namedEmailProviders).length + 2} /> : <>
      {!providers.data && <EmailSettingsLoadStatus label="プロバイダー設定" pending={providers.isFetching} error={providers.error}
        retry={() => void providers.refetch()} />}
      {providers.data && !active && <p className={descriptionClass}>テスト送信するには送信プロバイダーを設定してください。</p>}
      <Status error={test.error || restore.error} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading level={2} className="text-sm font-semibold text-(--color-text-primary)">送信プロバイダー</Heading>
        {providers.data?.selected && providers.data.fallback && <Button type="button" size="sm" variant="secondary"
          isDisabled={restore.isPending || test.isPending} onClick={() => { test.reset(); restore.mutate(); }}
          label={`${emailSenderName(providers.data.fallback)}の既存設定に戻す`} />}
      </div>
      <SettingsPanel>
        {providers.data && (Object.entries(namedEmailProviders) as [EmailProviderId, typeof namedEmailProviders[EmailProviderId]][])
          .map(([id, { name, description, icon }]) => {
            const profile = providers.data.profiles.find(item => item.id === id);
            const inUse = active === id;
            const status = inUse && !providers.data.selected ? "既存のSMTP設定で利用中"
              : inUse ? "利用中" : profile ? "設定済み" : "未設定";
            return (
              <EmailProviderDialog key={id} title={name} description={description}
                icon={<img src={icon} alt="" className={id === "resend" ? "size-10" : "size-6 object-contain"} />}
                status={status}>
                <NamedEmailProviderForm id={id} profile={profile} selected={providers.data.selected === id} />
              </EmailProviderDialog>
            );
          })}
        {!smtp.data && <div className="px-4 py-3">
          <EmailSettingsLoadStatus label="SMTP設定" pending={smtp.isFetching} error={smtp.error}
            retry={() => void smtp.refetch()} />
        </div>}
        {smtp.data && <EmailProviderDialog title="SMTP" description="外部のSMTPサーバーに接続します。"
          icon={<Mail className="size-5 text-(--color-text-secondary)" />}
          status={active === "smtp" ? "利用中" : smtp.data.hasPassword ? "設定済み" : "未設定"}>
          <form className="space-y-4" onSubmit={submit}>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_120px]">
              <FormTextInput label="SMTPホスト" htmlName="host" required maxLength={253} initialValue={smtp.data.host} />
              <FormTextInput label="ポート" htmlName="port" inputMode="numeric" required
                initialValue={String(smtp.data.port)} onChange={(_, event) => event.currentTarget.setCustomValidity("")} />
            </div>
            <p className={descriptionClass}>465は接続時にTLS、それ以外はSTARTTLSを使用します。</p>
            <FormTextInput
              label="SMTPユーザー名"
              htmlName="username"
              autoComplete="off"
              required
              maxLength={320}
              initialValue={smtp.data.username}
            />
            <FormTextInput
              label="SMTPパスワード"
              htmlName="password"
              type="password"
              autoComplete="new-password"
              maxLength={1000}
              required={!smtp.data.hasPassword}
              placeholder={smtp.data.hasPassword ? "設定済み。変更するときに入力" : undefined}
            />
            <FormTextInput
              label="送信元メールアドレス"
              htmlName="from"
              type="email"
              required
              maxLength={254}
              initialValue={smtp.data.from}
            />
            <Status error={save.error || check.error} />
            <div className="flex flex-wrap gap-2">
              <Button type="submit" className={buttonPrimary} isDisabled={pending} variant="primary" label="保存" />
              <Button
                type="button"
                variant="secondary"
                isDisabled={pending || !smtp.data.hasPassword}
                onClick={() => {
                  save.reset();
                  check.mutate();
                }}
                label="接続確認"
              />
            </div>
          </form>
        </EmailProviderDialog>}
        <GraphMailSettings graph={graph} active={active === "graph"} />
      </SettingsPanel>
      </>}
    </section>
  );
}

type GraphMail = { enabled: boolean; tenantId: string; clientId: string; from: string; hasSecret: boolean };
const graphMailKey = ["admin-settings", "graph-mail"];

function GraphMailSettings({ active, graph }: { active: boolean; graph: UseQueryResult<GraphMail> }) {
  const query = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    gcTime: 0,
    mutationFn: (data: object) => environmentApi("/graph-mail", "PUT", data),
    onSuccess() {
      toast({ body: "Microsoft Graphの設定を保存しました。" });
      void query.invalidateQueries({ queryKey: graphMailKey });
      void query.invalidateQueries({ queryKey: emailProvidersKey });
      void query.invalidateQueries({ queryKey: ["admin-login-methods"] });
      save.reset();
    },
  });
  const check = useMutation({
    mutationFn: () => environmentApi("/graph-mail/check", "POST"),
    onSuccess: () => { toast({ body: "Microsoft Graphの認証に成功しました。" }); },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    check.reset();
    const fields = new FormData(event.currentTarget);
    save.mutate({
      enabled: fields.get("enabled") === "on", tenantId: formText(fields, "tenantId"),
      clientId: formText(fields, "clientId"), clientSecret: formText(fields, "clientSecret"), from: formText(fields, "from"),
    });
    const secret = event.currentTarget.elements.namedItem("clientSecret");
    if (secret instanceof HTMLInputElement) secret.value = "";
  }

  const pending = save.isPending || check.isPending;
  if (!graph.data) return <div className="px-4 py-3">
    <EmailSettingsLoadStatus label="Microsoft Graph設定" pending={graph.isFetching} error={graph.error}
      retry={() => void graph.refetch()} />
  </div>;

  return (
    <EmailProviderDialog title="Microsoft Graph" description="Exchange Onlineのメールボックスから送信します。"
      icon={<img src={microsoftIcon} alt="" className="size-5 object-contain" />}
      status={active ? "利用中" : graph.data.enabled ? "設定済み" : graph.data.hasSecret ? "無効" : "未設定"}>
        <form className="space-y-4" onSubmit={submit}>
          <FormCheckbox htmlName="enabled" label="Microsoft Graphで送信する" initialValue={graph.data.enabled} />
          <FormTextInput
            label="テナントID"
            htmlName="tenantId"
            required
            maxLength={36}
            initialValue={graph.data.tenantId}
          />
          <FormTextInput
            label="クライアントID"
            htmlName="clientId"
            required
            maxLength={36}
            initialValue={graph.data.clientId}
          />
          <FormTextInput
            label="クライアントシークレット"
            htmlName="clientSecret"
            type="password"
            autoComplete="new-password"
            maxLength={1000}
            required={!graph.data.hasSecret}
            placeholder={graph.data.hasSecret ? "登録済み。変更するときに入力" : undefined}
          />
          <FormTextInput
            label="送信元Exchangeメールボックス"
            htmlName="from"
            type="email"
            required
            maxLength={254}
            initialValue={graph.data.from}
          />
          <Status error={save.error || check.error} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className={buttonPrimary} isDisabled={pending} variant="primary" label="保存" />
            <Button
              type="button"
              variant="secondary"
              isDisabled={pending || !graph.data.hasSecret}
              onClick={() => {
                save.reset();
                check.mutate();
              }}
              label="認証確認"
            />
          </div>
        </form>
    </EmailProviderDialog>
  );
}

export function useEnterpriseConnections() {
  return useQuery({
    queryKey: ["admin-settings", "enterprise"],
    queryFn: () => environmentApi<{
      saml: { enabled: boolean };
      scim: { enabled: boolean };
    }>("/enterprise"),
    retry: false,
  });
}
