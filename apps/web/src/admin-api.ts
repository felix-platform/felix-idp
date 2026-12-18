const messages: Record<string, string> = {
  invalid_organization: "組織名を確認してください。",
  organization_in_use: "組織名を確認してください。所属・招待・接続・アクセス設定が残る組織は削除できません。",
  invalid_customer_organization: "組織名を1〜100文字で入力してください。",
  invalid_customer_domain: "ドメイン名の形式を確認してください。例：example.com",
  invalid_invitation_role: "この組織で使用できるロールを選択してください。",
  invitation_role_in_use: "承諾待ちの招待で使用中です。招待を取り消してから削除してください。",
  invalid_customer_domains: "ドメイン名を10件以内で入力してください。",
  organization_exists: "同じ名前の組織がすでにあります。",
  current_issuer_readonly: "現在の環境のURLはIdPの配備設定で管理されています。",
  invalid_transfer: "移動元に環境を1つ以上残し、移動する環境を確認してください。",
  invalid_environment: "運営組織、プロジェクト、環境名と、配備済みIdPのURLを確認してください。",
  invalid_project: "組織名とプロジェクト名を確認してください。",
  project_exists: "この組織には同じ名前のプロジェクトがあります。",
  environment_access_denied: "このプロジェクトの管理権限がありません。",
  environment_not_found: "指定された環境が見つかりません。",
  environment_unavailable: "この環境に接続できませんでした。",
  environment_exists: "同じURLの環境、またはこのプロジェクトに同じ名前の環境がすでにあります。",
  self_logout: "ログイン中の管理者アカウントは、通常のログアウトを使用してください。",
  invalid_graph_mail: "Microsoft GraphのテナントID、クライアント情報、送信元を確認してください。",
  graph_mail_auth_failed: "Microsoft Graphの認証に失敗しました。テナントとクライアント情報を確認してください。",
  invalid_smtp: "SMTPの接続先、認証情報、送信元を確認してください。",
  smtp_unreachable: "SMTPに接続できません。接続先と認証情報を確認してください。",
  invalid_email_provider: "プロバイダーの設定と認証情報を確認してください。",
  email_test_failed: "テストメールを送信できませんでした。認証情報と送信元の設定を確認してください。",
  user_external_id_exists: "この外部IDはすでに使用されています。",
  invalid_profile: "名前と外部IDの入力を確認してください。",
  invalid_metadata: "キーと値の長さや入力内容を確認してください。",
  client_in_use: "設定済みのアプリケーションは削除できません。",
  invalid_client_url: "有効なHTTPSのURLを入力してください。",
  invalid_client_origin: "オリジンにはパスやワイルドカードを含めずに入力してください。",
  invalid_session_policy: "セッションの有効期間とタイムアウトの範囲を確認してください。",
  invalid_key: "キー名、権限、有効期限を確認してください。",
  invalid_key_membership: "有効な所属とロールの権限、組織のSSOポリシーを確認してください。",
  key_read_disabled: "アプリの環境APIの読み取りが許可されていません。",
  invalid_role: "スラッグは英小文字で始めてください。memberとadminは予約されています。",
  role_exists: "この組織では同じスラッグがすでに使われています。",
  role_in_use: "このロールは使用中です。先に他のロールに変更してください。",
  membership_changed: "所属の状態が変わりました。一覧を更新してください。",
  sso_required: "先に組織の設定でSSOの必須化を解除してください。",
  sso_unavailable: "組織のSSO接続を設定してください。",
  jit_domain_required: "初回ログイン時のユーザー作成（JIT）には、組織のドメインが1件以上必要です。",
  invalid_client: "クライアントID、アプリ名、コールバックURLの入力を確認してください。",
  client_exists: "このクライアントIDは使用されています。",
  recent_login_required: "登録には本人確認が必要です。",
  mfa_code_invalid: "コードが正しくないか、有効期限が切れています。",
  mfa_send_failed: "確認コードを送信できませんでした。しばらく待ってから再試行してください。",
  factor_invalid: "認証に失敗しました。新しいコードまたはパスキーで再試行してください。",
  rotation_pending: "切り替え期間中です。24時間後に再発行するか、即時失効を選択してください。",
  invalid_networks: "IPv4・IPv6またはCIDRを最大50件まで入力してください。",
  ip_denied: "このIPアドレスからはアクセスできません。",
  ip_lockout: "管理画面から締め出されないよう、現在のIPアドレスを許可してください。",
  invalid_saml: "テナントIDと署名証明書（PEM形式・有効期間内）を確認してください。",
  unlinked_saml: "このテナントのMicrosoftアカウントを先に管理メンバーに連携してください。",
  stale_saml: "設定が更新されています。閉じてから開き直してください。",
  invalid_method: "有効化するにはクライアントID、シークレット、必要なテナントIDを入力してください。",
  not_found: "設定が見つかりませんでした。",
  invalid_credentials: "管理者のメールアドレスとパスワードを確認してください。",
  invalid_email: "メールアドレスを確認してください。",
  email_unavailable: "先にEmailsでメールの送信元を設定してください。",
  invitation_client_unavailable: "この環境の既定のアプリケーションとアクセス制御を確認してください。",
  invitation_sso_required: "この組織はSSOが必須です。SSOの接続先からユーザーを追加してください。",
  invitation_exists: "この宛先に承諾待ちの招待があります。",
  invitation_not_pending: "この招待は期限切れか、処理済みです。",
  invitation_recipient_unavailable: "このアカウントには招待を送れません。",
  invitation_login_unavailable: "先に接続アプリのメールまたはパスワードログインを有効にしてください。",
  invitation_resend_wait: "招待の送信から1分後に再送できます。",
  invalid_invitation_filter: "招待の検索条件を確認してください。",
  invalid_user_filter: "ユーザーの絞り込み条件を選び直してください。",
  invalid_user_sort: "ユーザーの並び順を選び直してください。",
  invalid_organization_external_id: "外部IDは64文字以内で入力してください。",
  organization_external_id_exists: "この外部IDはすでに使われています。",
  invalid_organization_membership: "ユーザーと組織を選び直してください。",
  email_exists: "このメールアドレスのアカウントはすでに登録されています。",
  unauthorized: "セッションが切れました。もう一度ログインしてください。",
  account_inactive: "対象アカウントが無効か、見つかりませんでした。",
  account_not_disabled: "対象アカウントは無効になっていないか、見つかりませんでした。",
  directory_managed: "ディレクトリで管理されているアカウントです。同期元で有効化してください。",
  member_email_mismatch: "対象メンバーのメールアドレスを正確に入力してください。",
  member_exists: "このメールアドレスのメンバーは登録済みです。",
  invalid_display_name: "表示名は100文字以内で入力してください。",
  invalid_search: "検索条件は254文字以内で入力してください。",
  dashboard_provider_unconfigured: "チームの認証設定で、先にプロバイダーの接続情報を保存してください。",
  invalid_member_filter: "権限と状態の絞り込み条件を選び直してください。",
  member_not_found: "メンバーの状態が変わった可能性があります。一覧を更新して確認してください。",
  busy: "ログインが混み合っています。少し待ってからお試しください。",
};

export class AdminError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(Object.hasOwn(messages, code) ? messages[code] : "操作を完了できませんでした。");
  }
}

export function selectedEnvironment() {
  return new URLSearchParams(window.location.search).get("environment");
}

export function environmentHref(issuer: string, defaultIssuer?: string) {
  if (!defaultIssuer) return issuer;
  const url = new URL(window.location.href);
  const { tab } = Object.fromEntries(url.searchParams);
  url.search = "";
  if (tab && url.pathname !== "/applications" && url.pathname !== "/organizations") url.searchParams.set("tab", tab);
  if (issuer !== defaultIssuer) url.searchParams.set("environment", issuer);
  return url.pathname + url.search;
}

export function environmentApi<T>(path: string, method = "GET", data?: object): Promise<T> {
  return api<T>(`/environment${path}`, method, data);
}

export async function api<T>(path: string, method = "GET", data?: object): Promise<T> {
  const headers = new Headers();
  if (data) headers.set("Content-Type", "application/json");
  const environment = selectedEnvironment();
  if (environment && (path === "/workspace" || path === "/team/ip-allowlist/app" || path.startsWith("/environment/"))) {
    headers.set("X-Aiquis-Environment", environment);
  }
  const response = await fetch(`/admin/api${path}`, {
    method,
    credentials: "same-origin",
    headers,
    body: data ? JSON.stringify(data) : undefined,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new AdminError(response.status, payload?.error);
  return payload;
}
