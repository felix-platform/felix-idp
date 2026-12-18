import { Code } from "@astryxdesign/core/Code";
import { Card } from "@astryxdesign/core/Card";
import { Banner } from "@astryxdesign/core/Banner";
import { Heading } from "@astryxdesign/core/Heading";
import { FormTextInput } from "./form-text-input";
import { issuerPath } from "./issuer-path";
import { Button } from "@astryxdesign/core/Button";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { AdminError, api } from "./admin-api";
import { LoadingPage } from "./loading";

type Kind = "totp" | "passkey" | "recovery";
export type FactorState = Record<Kind, boolean> & { enroll?: boolean };
async function factorRequest<T>(app: boolean, action: string, payload: object): Promise<T> {
  if (!app) return api<T>("/security/" + action, "POST", payload);
  const response = await fetch(issuerPath + "/sign-in/factor/" + action, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
  });
  if (!response.ok) throw new Error("追加認証に失敗しました。コードを確認するか、ログインをやり直してください。");
  return response.json();
}
type FactorFlow = {
  request<T>(action: "begin" | "finish", payload: object): Promise<T>;
  complete(redirect?: string): void;
};

export function DashboardSecurity({ pending = false, app, flow }: { pending?: boolean; app?: FactorState; flow?: FactorFlow }) {
  const request = <T,>(action: "begin" | "finish", payload: object) =>
    flow ? flow.request<T>(action, payload) : factorRequest<T>(!!app, action, payload);
  function complete(redirect?: string) {
    if (flow) return flow.complete(redirect);
    if (redirect) return window.location.assign(redirect);
    window.location.reload();
  }
  const { data: dashboard, isPending } = useQuery({
    queryKey: ["security", pending], queryFn: () => api<FactorState>("/security"), gcTime: 0, enabled: !app,
  });
  const [reenroll, setReenroll] = useState(false);
  const data = reenroll ? { enroll: true, passkey: false, totp: false, recovery: false } : app ?? dashboard;
  const [issued, setIssued] = useState<{ codes: string[]; redirect?: string }>();
  const [kindInput, setKind] = useState<Kind>("totp");
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string>();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [reauth, setReauth] = useState<Kind>();
  const [verificationCode, setVerificationCode] = useState("");
  const [sent, setSent] = useState(false);
  async function run(work: () => Promise<void>, requested?: Kind) {
    setBusy(true);
    setError("");
    try { await work(); }
    catch (e) {
      if (!app && !pending && e instanceof AdminError && e.code === "recent_login_required") {
        setReauth(requested);
      } else {
        setError(e instanceof AdminError ? e.message : requested === "passkey"
          ? "パスキーの操作を完了できませんでした。端末の確認画面で、もう一度お試しください。"
          : e instanceof Error ? e.message : "操作に失敗しました。");
      }
    }
    finally { setBusy(false); }
  }
  if (issued) return <section className="mx-auto max-w-md space-y-4 p-5">
    <Heading level={2} className="text-lg font-semibold">リカバリーコード</Heading>
    <p>各コードは1回限りです。以前のコードは無効になりました。安全な場所に保存してください。再表示はできません。</p>
    <pre className="select-all text-sm">{issued.codes.join("\n")}</pre>
    <Button label="保存して続ける" onClick={() => complete(issued.redirect)} />
  </section>;
  if (!app && isPending) return <LoadingPage />;
  if (!data) return <Banner status="error" role="alert" title="認証情報を取得できません。再ログインしてください。" />;
  const finish = async (kind: Kind, payload: object) => {
    const result = await request<{codes?: string[]; redirect?: string; reenroll?: boolean}>("finish", { kind, ...payload });
    if (flow && result.reenroll) {
      setSecret(undefined);
      setCode("");
      return setReenroll(true);
    }
    if (result.codes) return setIssued({ codes: result.codes, redirect: result.redirect });
    complete(result.redirect);
  };
  function cancelVerification() {
    setReauth(undefined);
    setVerificationCode("");
    setSent(false);
    setError("");
  }
  const begin = (kind: Kind, verificationCode?: string) => run(async () => {
    async function options<T>() {
      const result = await request<T>("begin", { kind, verificationCode });
      cancelVerification();
      return result;
    }
    if (kind !== "passkey") {
      setKind(kind);
      const result = await options<{secret?: string}>();
      setSecret(result.secret ?? "");
      return;
    }
    const { startRegistration, startAuthentication } = await import("@simplewebauthn/browser");
    const response = data.passkey && !data.enroll
      ? await startAuthentication({optionsJSON: await options()})
      : await startRegistration({optionsJSON: await options()});
    await finish(kind, {response});
  }, kind);
  return <section className={pending ? "mx-auto mt-16 max-w-md p-5" : "mt-6"}>
    <Heading level={2} className="mb-3 text-lg font-semibold">{pending ? "追加認証" : "多要素認証"}</Heading>
    <Card padding={5} className="space-y-4 text-sm">
      <p>{data.enroll ? "認証アプリまたはパスキーを登録してください。復旧時は以前の認証方法が置き換わります。" : pending ? "登録した方法で本人確認を完了してください。" : "次回からログイン時に追加認証が必要です。登録・解除するとほかの端末はログアウトします。"}</p>
      {(["totp","passkey","recovery"] as const).map(kind => (kind === "recovery" ? pending && data.recovery : data.enroll || !pending || data[kind]) &&
        <div key={kind} className="flex items-center justify-between gap-2">
          <span>{kind === "totp" ? "認証アプリ" : kind === "recovery" ? "リカバリーコード" : "パスキー"}</span>
          <Button isDisabled={busy || !!reauth || secret !== undefined} onClick={() => void begin(kind)}
            label={data.enroll ? "登録する" : pending ? "認証する" : data[kind] ? "認証して解除" : "登録する"} />
        </div>)}
      {secret !== undefined && <form className="space-y-3" onSubmit={e => {
        e.preventDefault(); void run(() => finish(kindInput, {code: code.trim()}));
      }}>
        {secret && <p>認証アプリに次の設定キーを手動で登録してください。<Code className="block break-all py-2">{secret}</Code></p>}
        <FormTextInput label="確認コード" isLabelHidden
          inputMode={kindInput === "totp" ? "numeric" : "text"} autoComplete="one-time-code" required
          pattern={kindInput === "totp" ? "[0-9]{6}" : "[a-f0-9]{24}"} placeholder={kindInput === "totp" ? "6桁の確認コード" : "リカバリーコード"}
          value={code} onChange={setCode} />
        <Button type="submit" isDisabled={busy} label={!pending && data.totp ? "解除を確定" : "確認する"} />
        <Button type="button" variant="ghost" label="キャンセル" onClick={() => { setSecret(undefined); setCode(""); }} />
      </form>}
      {pending && !app && <Button variant="ghost" label="ログインに戻る" onClick={() => void run(async () => {
        await api("/session", "DELETE"); window.location.reload();
      })} />}
    </Card>
    {reauth && <Card padding={4} className="mt-3 space-y-3 text-sm">
      <Heading level={3}>本人確認</Heading>
      <p role="status">{sent ? "登録メールアドレスに送った6桁のコードを5分以内に入力してください。" :
        "登録メールアドレスに確認コードを送信します。確認後、" + (reauth === "passkey" ? "パスキー" : "認証アプリ") + "の登録に進みます。"}</p>
      <form className="space-y-3" onSubmit={e => {
        e.preventDefault();
        if (!busy && sent) void begin(reauth, verificationCode);
      }}>
        {sent && <FormTextInput label="確認コード" autoComplete="one-time-code" inputMode="numeric"
          required pattern="[0-9]{6}" value={verificationCode} onChange={setVerificationCode} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" isDisabled={busy} label="キャンセル" onClick={cancelVerification} />
          <Button type="button" isDisabled={busy} label={sent ? "再送する" : "確認コードを送信"} onClick={() => void run(async () => {
            await api("/security/send-code", "POST", {kind: reauth});
            setVerificationCode("");
            setSent(true);
          })} />
          {sent && <Button type="submit" isDisabled={busy} label="確認して登録に進む" />}
        </div>
      </form>
    </Card>}
    {error && <Banner status="error" role="alert" title={error} />}
  </section>;
}
