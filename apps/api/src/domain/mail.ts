import { microsoftTenantPattern, normalizeEmail } from "./identity.ts";

export type MailMessage = { email: string; subject: string; text: string; requestId: string };
export type SmtpConfig = { host: string; port: number; username: string; password: string; from: string };
export type GraphConfig = { tenantId: string; clientId: string; clientSecret: string; from: string };
export type ProviderAccount = { region: string | null; username: string | null; accountId: string | null };
export type ProviderConfig = ProviderAccount & { id: string; from: string; credential: string };
export type LoginMessage = Pick<MailMessage, "email" | "requestId"> & { code: string; scope: string };

export const emailProviderIds = ["ses", "cloudflare", "resend", "sendgrid"];
const awsRegion = /^[a-z]{2}(?:-[a-z0-9]+)+-[1-9][0-9]?$/;
const smtpPresets = {
  resend: { host: "smtp.resend.com", port: 465, username: "resend" },
  sendgrid: { host: "smtp.sendgrid.net", port: 587, username: "apikey" },
};

export function namedProviderSmtp(config: ProviderConfig): SmtpConfig {
  const { id, region, username, from, credential: password } = config;
  if (id === "ses" && region && username) {
    return { host: `email-smtp.${region}.amazonaws.com`, port: 587, username, from, password };
  }
  if (id !== "resend" && id !== "sendgrid") throw new Error("Invalid SMTP provider");
  return { ...smtpPresets[id], from, password };
}

export function identifySmtpProvider(config?: Omit<SmtpConfig, "password"> | null):
  ({ id: string; from: string } & Partial<ProviderAccount>) | null {
  if (!config) return null;
  const { host, username, from } = config;
  const found = Object.entries(smtpPresets).find(([, preset]) => host === preset.host && username === preset.username);
  if (found) return { id: found[0], from };
  const region = /^email-smtp\.([a-z0-9-]+)\.amazonaws\.com$/.exec(host)?.[1];
  return region && awsRegion.test(region) ? { id: "ses", region, username, from } : null;
}

export function readNamedEmailProvider(id: string, input: Record<string, unknown>) {
  const trimmed = (value: unknown) => typeof value === "string" ? value.trim() : "";
  const from = normalizeEmail(input?.from);
  const supplied = input?.credential;
  if (!emailProviderIds.includes(id) || !from || (supplied !== undefined
    && (typeof supplied !== "string" || supplied.length > 1000 || /[\r\n\0]/.test(supplied)))) return null;

  const region = id === "ses" ? trimmed(input.region).toLowerCase() : null;
  const username = id === "ses" ? trimmed(input.username) : null;
  const accountId = id === "cloudflare" ? trimmed(input.accountId).toLowerCase() : null;
  if (id === "ses" && (!region || !awsRegion.test(region) || !username || username.length > 320 || /[\r\n\0]/.test(username))) return null;
  if (id === "cloudflare" && (!accountId || !/^[a-f\d]{32}$/.test(accountId))) return null;
  return { from, region, username, accountId, credential: trimmed(supplied) };
}

export function readSmtpSettings(input: Record<string, unknown>) {
  const host = typeof input?.host === "string" ? input.host.trim().toLowerCase() : "";
  const port = Number(input?.port);
  const username = typeof input?.username === "string" ? input.username.trim() : "";
  const from = normalizeEmail(input?.from);
  const password = input?.password;
  if (!/^[a-z0-9.:-]{1,253}$/.test(host) || !Number.isInteger(port) || port < 1 || port > 65535
    || !username || username.length > 320 || !from
    || (password !== undefined && (typeof password !== "string" || password.length > 1000))) return null;
  return { host, port, username, from, password };
}

export function readGraphMailSettings(input: Record<string, unknown>) {
  const tenantId = typeof input?.tenantId === "string" ? input.tenantId.trim().toLowerCase() : "";
  const clientId = typeof input?.clientId === "string" ? input.clientId.trim().toLowerCase() : "";
  const from = normalizeEmail(input?.from);
  const clientSecret = input?.clientSecret;
  if (!microsoftTenantPattern.test(tenantId) || !microsoftTenantPattern.test(clientId) || !from
    || typeof input.enabled !== "boolean"
    || (clientSecret !== undefined && (typeof clientSecret !== "string" || clientSecret.length > 1000))) return null;
  return { tenantId, clientId, clientSecret, from, enabled: input.enabled };
}

export function loginEmailContent({ code, scope }: LoginMessage) {
  if (scope === "admin-mfa") return {
    subject: "Felix IdP 多要素認証の登録コード",
    text: `管理画面の多要素認証を登録するための確認コードは ${code} です。5分以内に入力してください。本人以外には教えないでください。`,
  };
  const purpose = scope.startsWith("admin") ? "管理画面" : "接続アプリ";
  const reset = scope.endsWith("-reset");
  return {
    subject: reset ? "Felix IdP パスワード再設定コード" : "Felix IdP ログイン確認コード",
    text: `${purpose}の${reset ? "パスワード再設定コード" : "確認コード"}は ${code} です。5分以内に画面に入力してください。
このメールに心当たりがない場合は破棄してください。`,
  };
}

export function memberInvitationEmailContent(issuer: URL | string) {
  const loginUrl = new URL("/", issuer).href;
  return {
    subject: "Felix IdP チームメンバーへの招待",
    text: `Felix IdPの管理メンバーに招待されました。次のURLを開き、このメールアドレスで管理画面にサインインしてください。

${loginUrl}`,
  };
}
