import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { FormTextInput } from "./form-text-input";
import { useMutation } from "@tanstack/react-query";
import { useEffect, useState, type FormEvent } from "react";

const errors: Record<string, string> = {
  invalid_email: "メールアドレスを確認してください。",
  invalid_code: "コードが正しくないか、有効期限が切れています。",
  ip_denied: "組織のIP制限によりログインできません。",
  invalid_new_password: "12〜256文字で、メールアドレスや単純な繰り返しを避けてください。",
  invalid_credentials: "メールアドレスまたはパスワードを確認してください。",
  interaction_expired: "ログインの有効期限が切れました。元のアプリから開き直してください。",
  email_unavailable: "現在メールでログインできません。",
  method_unavailable: "現在パスワードでログインできません。",
  busy: "ログインが混み合っています。少し待ってからお試しください。",
};
export type AuthResult = { redirect?: string; resendAfterSeconds?: number };
type LoginMode = "email" | "password" | "reset";

export type LoginMethod = "email" | "password" | "google" | "microsoft" | "saml";

export function LastUsedBadge() {
  return <Badge className="signin-last-used" label="前回使用" variant="neutral" />;
}

async function authenticate(path: string, data: object): Promise<AuthResult> {
  const response = await fetch(path, {
    method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(errors[result?.error] || "処理できませんでした。もう一度お試しください。");
  return result;
}

type LoginAddress = { value: string; onChange: (value: string) => void };

export function useCodeResend() {
  const [resend, setResend] = useState({ until: 0, seconds: 0 });
  useEffect(() => {
    if (!resend.until) return;
    const timer = window.setInterval(() => {
      setResend(({ until }) => {
        const seconds = Math.max(0, Math.ceil((until - Date.now()) / 1000));
        return { until: seconds ? until : 0, seconds };
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resend.until]);
  return [resend, setResend] as const;
}

function EmailCodeForm({ address, endpoint, reset, lastUsed, complete }: {
  address: LoginAddress;
  endpoint: string;
  reset: boolean;
  lastUsed: boolean;
  complete: (result: AuthResult) => void;
}) {
  const [email, setEmail] = useState("");
  const [resend, setResend] = useCodeResend();
  const action = useMutation({
    gcTime: 0,
    mutationFn: (fields: { email: string; code?: string; password?: string }) =>
      authenticate(`${endpoint}/${fields.code === undefined ? "start" : "verify"}`, { ...fields, reset }),
    onSuccess(result, fields) {
      if (fields.code !== undefined) complete(result);
      else {
        const seconds = Math.max(0, result.resendAfterSeconds ?? 0);
        setResend({ until: seconds ? Date.now() + seconds * 1000 : 0, seconds });
        setEmail(fields.email);
      }
    },
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    action.mutate(email ? { email, code: String(fields.get("code") ?? ""),
      ...(reset ? { password: String(fields.get("password") ?? "") } : {}) }
      : { email: String(fields.get("email") ?? "").trim() });
  }

  const startLabel = reset ? "再設定コードを送る" : "メールで続ける";
  const verifyLabel = reset ? "パスワードを再設定する" : "サインイン";
  const pendingLabel = action.variables?.code === undefined ? "送信中…" : "確認中…";

  return (
    <form key={email ? "verify" : "start"} onSubmit={submit} className="signin-form">
      {email ? (
        <>
          <p className="break-all text-sm text-[color:var(--color-text-secondary)]" role="status">
            {email} が登録済みの場合、{reset ? "再設定コード" : "確認コード"}が届きます。
          </p>
          <FormTextInput
            controlClassName="signin-control"
            label="6桁の確認コード"
            htmlName="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            hasAutoFocus
            containerClassName="w-full"
          />
          {reset && <FormTextInput
            controlClassName="signin-control"
            label="新しいパスワード（12文字以上）"
            type="password"
            htmlName="password"
            autoComplete="new-password"
            minLength={12}
            maxLength={256}
            required
          />}
        </>
      ) : (
        <FormTextInput
          controlClassName="signin-control"
          label="メールアドレス"
          type="email"
          htmlName="email" {...address}
          placeholder="メールアドレス"
          autoCapitalize="none"
          hasSpellCheck={false}
          autoComplete="email"
          maxLength={254}
          required
          containerClassName="w-full"
        />
      )}
      {action.error && <Banner status="error" role="alert" title={action.error.message} />}
      <Button
        type="submit"
        size="lg"
        className="signin-action"
        isDisabled={action.isPending}
        variant="primary"
        endContent={lastUsed && !email && !reset && <LastUsedBadge />}
        label={action.isPending ? pendingLabel : email ? verifyLabel : startLabel}
      />
      {email && (
        <div className="flex flex-wrap justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            isDisabled={action.isPending}
            onClick={() => {
              setEmail("");
              setResend({ until: 0, seconds: 0 });
              action.reset();
            }}
            label="メールアドレスを変更"
          />
          <Button
            type="button"
            variant="ghost"
            isDisabled={action.isPending || resend.seconds > 0}
            onClick={() => action.mutate({ email })}
            label={resend.seconds > 0 ? `コードを再送（あと${resend.seconds}秒）` : "コードを再送"}
          />
        </div>
      )}
    </form>
  );
}

export function LocalLogin({ address, endpoint, passwordEndpoint, email, password, reset, lastUsed, onSignIn }: {
  address: LoginAddress;
  endpoint: string;
  passwordEndpoint: string;
  email: boolean;
  password: boolean;
  reset: boolean;
  lastUsed?: LoginMethod;
  onSignIn: (result: AuthResult) => void;
}) {
  const [selected, setSelected] = useState<LoginMode>();
  const [notice, setNotice] = useState("");
  const mode = selected ?? (email ? "email" : "password");
  const login = useMutation({
    gcTime: 0,
    mutationFn: (form: { email: string; password: string }) => authenticate(passwordEndpoint, form),
    onSuccess: onSignIn,
  });

  function choose(next: LoginMode) {
    login.reset();
    setNotice("");
    setSelected(next);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    login.mutate({ email: String(fields.get("email") ?? ""), password: String(fields.get("password") ?? "") });
  }

  return (
    <div className="signin-local">
      {notice && <Banner role="status" status="info" title={notice} />}
      {mode === "password" ? (
        <form onSubmit={submit} className="signin-form">
          <FormTextInput
            controlClassName="signin-control"
            label="メールアドレス"
            type="email"
            htmlName="email" {...address}
            placeholder="メールアドレス"
            autoCapitalize="none"
            hasSpellCheck={false}
            autoComplete="username"
            maxLength={254}
            required
          />
          <FormTextInput
            controlClassName="signin-control"
            label="パスワード"
            type="password"
            htmlName="password"
            autoComplete="current-password"
            maxLength={256}
            required
            placeholder="パスワード"
          />
          {login.error && <Banner status="error" role="alert" title={login.error.message} />}
          <Button
            type="submit"
            size="lg"
            className="signin-action"
            isDisabled={login.isPending}
            variant="primary"
            endContent={lastUsed === "password" && <LastUsedBadge />}
            label={login.isPending ? "確認中…" : "パスワードで続ける"}
          />
        </form>
      ) : (
        <EmailCodeForm address={address} key={mode} endpoint={endpoint} reset={mode === "reset"} lastUsed={lastUsed === "email"} complete={(result) => {
          if (mode === "email") onSignIn(result);
          else if (result.redirect) window.location.replace(result.redirect);
          else {
            choose("password");
            setNotice("パスワードを再設定しました。新しいパスワードでログインできます。");
          }
        }} />
      )}
      <div className="signin-alternatives">
        {mode !== "email" && email && <Button
          type="button"
          variant="ghost"
          onClick={() => choose("email")}
          label={lastUsed === "email" ? "確認コードでログイン（前回使用）" : "確認コードでログイン"}
        />}
        {mode !== "password" && password && <Button
          type="button"
          variant="ghost"
          onClick={() => choose("password")}
          label={lastUsed === "password" ? "パスワードでログイン（前回使用）" : "パスワードでログイン"}
        />}
        {mode === "password" && reset && <Button type="button" variant="ghost" onClick={() => choose("reset")} label="パスワードを再設定" />}
      </div>
    </div>
  );
}
