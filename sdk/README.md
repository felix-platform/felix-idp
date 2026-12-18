# Felix IdP Node.js SDK

接続アプリのバックエンドでログインURLを作り、Felix IdPの認可コードを交換するSDKです。Node.js 20.19以降の20系、22.12以降の22系、または24以降に対応します。

## インストール

SDKのディレクトリで `npm ci` と `npm pack` を実行します。生成された `felix-idp-0.9.0.tgz` を利用側のプロジェクトで `npm install /path/to/felix-idp-0.9.0.tgz` でインストールします。

## 0.7.0への更新

管理画面でプロジェクトと環境を選び、概要の環境変数をコピーしてください。ProductionとStagingはどちらも `IDP_ISSUER=https://idp.example.com/user_management/<環境のClient ID>` の形式です。環境のClient IDはこのURLの一部です。認証には同じ環境でアプリごとに発行した `CLIENT_ID` と `CLIENT_SECRET` を使います。

旧形式の管理対象Issuerは切り替え時に更新し、再ログインしてください。環境管理を使わない単独のIdPでは、引き続きオリジンを指定できます。

## 0.5.0への更新

先にサーバーを更新し、OIDC Discovery の `scopes_supported` に `aiquis.session` があることを確認してください。SDKはこのスコープで認可を開始し、従来の `erpboost.session` で発行されたトークンも有効期限まで確認できます。クライアントID、シークレット、コールバックURLは継続利用できます。

## ログイン開始

IdPにクライアントとコールバックURLを登録します。クライアントシークレットは接続アプリのサーバーに保存します。ブラウザとネイティブアプリでコールバックURLが異なる場合は、URLごとにSDKのインスタンスを作成します。

```ts
import { FelixIdp } from "@felix/idp";

const idp = new FelixIdp({
  issuer: "https://idp.example.com",
  clientId: process.env.CLIENT_ID!,
  clientSecret: process.env.CLIENT_SECRET!,
  redirectUri: "https://app.example.com/auth/callback",
});

const { url, flow } = idp.getAuthorizationUrl();
```

`flow` をログインを開始したブラウザに紐づけてサーバー側で短時間保存し、`url` にリダイレクトします。通常はIdPの既存セッションを利用できます。明示的に再認証を求める場合は `idp.getAuthorizationUrl({ forceLogin: true })` を使います。

## コールバック

保存した `flow` を一度だけ読み出し、コールバックURLと一緒に渡します。バックエンドがURLではなくパラメータを受け取る構成では、同じブラウザに紐づいた `flow` と、受信した `code`、`state`、および受信していれば `iss` を含む `URLSearchParams` を渡せます。

```ts
const result = await idp.authenticateWithCode(request.url, flow);
```

招待を受けて初回ログイン時にユーザーを登録するアプリは、`getAuthorizationUrl({ requestInvitation: true })` で `aiquis.invitation` を追加できます。承諾時のセッションかつ招待先のクライアントでのみ、`authenticateWithCode` が検証したIDトークンから `invitation` を返します。有効期間はそのセッション内で最長1時間です。通常ログインでは省略されます。

- `invitation.id` をIssuer、クライアントIDと一緒に記録し、同じ招待を二重に適用しないでください。
- `invitation.email` は承諾時に本人確認したアドレスです。既存ユーザーとの照合にはIssuer、クライアントID、`subject` の組を使います。
- `invitation.organization` は `{ id, name, role }` または `null` です。管理者として招待され、今も管理者の場合に限り `admin` を返します。その他のロールは `member` です。

SDKの標準の `state` に代わり、ネイティブコールバックでアプリが認証付き暗号化した `state` を使う場合は、復号してリクエストとの紐づきを確認した後、その `state` と保存済みの `nonce`・PKCE verifierを渡します。

SDKは、保存した `state` とPKCEで認可コードを検証し、IDトークンの署名、発行元、対象クライアント、期限、`nonce` を検証します。`result.subject` をアプリ側の利用者IDに紐づけ、アプリのセッションを発行します。`result.accessToken` と `result.idToken` はサーバー側で扱います。`result.expiresIn` は秒単位です。

## セッション確認

```ts
const active = await idp.isSessionActive(result.accessToken, result.subject);
```

当該クライアント・ユーザーの有効なトークンで、セッション確認用のスコープを持つ場合に `true` を返します。失効済みのトークンは `false` になります。`introspectAccessToken` を使うと、有効なトークンのユーザーIDとスコープも確認できます。IdPへの問い合わせが失敗した場合は例外になります。接続アプリでは、その場合も対象セッションのアクセスを拒否します。

## サーバーからの一覧取得

アプリケーションの認証情報でプロジェクトAPIの読み取りを許可してください。設定値はサーバーのシークレット管理サービスから渡し、ブラウザに渡さないでください。

```ts
import { FelixIdp } from "@felix/idp";

const idp = new FelixIdp({
  issuer: process.env.IDP_ISSUER!,
  clientId: process.env.CLIENT_ID!,
  clientSecret: process.env.CLIENT_SECRET!,
  redirectUri: "https://app.example.com/auth/callback",
});
const { accounts, hasMore } = await idp.listUsers({ page: 1, q: "example.com" });
const clients = await idp.listApplications();
```

一覧の取得ごとに Client Credentials で `environment.read` のトークンを発行します。自前でAPIを呼び出す場合は `await idp.getAccessToken()` の `accessToken` と `expiresIn` を利用できます。ログイン時の多要素認証と復旧はIdP画面が処理します。

## アプリのAPIキーを使う

サーバーで `FelixApi` に対象環境のIssuerとアプリのAPIキーを渡します。環境の一覧を取得する場合はアプリの「環境APIの読み取り」を有効にし、必要に応じて `users:read`、`organizations:read`、`applications:read` をキーに付与します。

```ts
import { FelixApi } from "@felix/idp";

const api = new FelixApi({
  issuer: process.env.AIQUIS_IDP_ISSUER!,
  apiKey: process.env.AIQUIS_IDP_API_KEY!,
});
const { accounts, hasMore } = await api.listUsers({ page: 1 });
```

`keys:validate` を付けたアプリのキーでは、`await api.validateApiKey(value)` で組織またはユーザーが提示したキーの所有者（`owner`）、権限（`permissions`）、期限（`expiresAt`）を取得できます。ユーザーの権限は現在の所属ロールで許可された範囲に限定されます。検証に失敗した場合はアクセスを拒否してください。検証後も操作対象の組織と要求された権限を照合してください。

## 全端末ログアウト

サーバー側でログイン時の accessToken と subject をセッションに保存し、保護対象のリクエストごとに isSessionActive で確認します。無効ならアプリ側のセッションを削除し、通信障害の場合もアクセスを許可しません。CSRF対策済みのログアウト処理で次を呼び出すと、同一ユーザーの全アプリ・全端末のIdPセッションを失効させます。各アプリの独自Cookieは各アプリが削除してください。サーバー側に新しいログアウトAPIが必要です。

```ts
await idp.logoutEverywhere(session.accessToken);
```

TypeScriptの実装例は [examples/lifecycle.mts](examples/lifecycle.mts) にあります。配布パッケージにはビルド済みの `examples/lifecycle.mjs` も含まれます。

### 組織とユーザー（0.4.0）

対応するIdPとプロジェクトAPIの読み取り権限が必要です。組織の管理者はダッシュボードの管理者とは別です。

```ts
const { organizations, hasMore } = await idp.listOrganizations({ q: "example.com" });
for await (const org of idp.iterateOrganizations()) {
  for await (const user of idp.iterateUsers({ organizationId: org.id, status: "active" })) {
    const role = user.organizations.find(item => item.id === org.id)?.role;
    console.log(org.id, user.id, role);
  }
}
```

未所属は `organizationId: "none"` で取得します。単一ページは `listUsers` と `listOrganizations`、全ページは非同期イテレーターを使います。一覧APIのHTTPエラーは `FelixApiError` の `status` と `retryAfter` で判定できます。
