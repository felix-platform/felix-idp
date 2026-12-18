import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { DashboardSecurity, type FactorState } from "./dashboard-security";
import { useCodeResend } from "./email-login";
import { FormTextInput } from "./form-text-input";
import { useInvitationUpdates } from "./invitation-updates";
import { issuerPath } from "./issuer-path";
import { LoadingForm } from "./loading";
import { SignInScreen } from "./sign-in-screen";

type Preview = {
  email: string; organization: string | null; application: string;
  rule: "exact" | "domain" | "any"; requiresPassword: boolean;
};
type Result =
  | { step: "code"; email: string; resendAfterSeconds: number }
  | { step: "factor"; email: string; factor: FactorState }
  | { step: "complete"; email: string; redirect?: string | null };

const messages: Record<string, string> = {
  invitation_not_pending: "この招待リンクは利用できません。管理者に新しい招待を依頼してください。",
  invitation_login_unavailable: "この環境のログイン方法が設定されていません。管理者にお問い合わせください。",
  invitation_recipient_unavailable: "このアカウントに招待を適用できません。管理者にお問い合わせください。",
  invitation_sso_required: "この組織ではSSOが必要です。組織の管理者にお問い合わせください。",
  invitation_client_unavailable: "招待先のアプリを利用できません。管理者にお問い合わせください。",
  invitation_code_unavailable: "確認コードを送信できませんでした。しばらく待ってからお試しください。",
  email_unavailable: "確認メールを送信できません。管理者にお問い合わせください。",
  invalid_invitation_email: "招待を承諾できるメールアドレスを入力してください。",
  invalid_code: "確認コードが正しくないか、有効期限が切れています。",
  invalid_credentials: "メールアドレスまたはパスワードを確認してください。",
  invalid_new_password: "12〜256文字で、メールアドレスや単純な繰り返しを避けてください。",
  factor_invalid: "追加認証に失敗しました。入力内容を確認するか、招待リンクを開き直してください。",
  ip_denied: "組織のIP制限によりログインできません。",
};

class InvitationUnavailable extends Error {}

async function invitation<T>(action: "preview" | "accept" | "factor/begin" | "factor/finish", data: object): Promise<T> {
  const response = await fetch(issuerPath + "/invitation/" + action, {
    method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data),
  });
  const result = await response.json().catch(() => null);
  if (result?.error === "invitation_not_pending") throw new InvitationUnavailable(messages.invitation_not_pending);
  if (!response.ok || !result) throw new Error(messages[result?.error] ?? "招待を確認できませんでした。");
  return result;
}

export function AcceptInvitation() {
  const token = useLocation({ select: location => location.hash });
  return <InvitationForm key={token} token={token} />;
}

function InvitationForm({ token }: { token: string }) {
  const [step, setStep] = useState<Result>();
  const [address, setAddress] = useState<string>();
  const [resend, setResend] = useCodeResend();
  const [code, setCode] = useState("");
  const notify = useInvitationUpdates(() => {
    if (preview.isEnabled) void preview.refetch();
  });

  function complete(email: string, redirect?: string | null) {
    notify();
    if (window.location.hash.slice(1) !== token) return;
    if (redirect) return window.location.replace(redirect);
    setStep({ step: "complete", email });
  }

  const accept = useMutation({
    gcTime: 0,
    mutationFn: (fields: { email: string; code?: string; password?: string }) =>
      invitation<Result>("accept", { token, ...fields }),
    onSuccess(result) {
      if (result.step === "complete") return complete(result.email, result.redirect);
      if (result.step === "code") {
        setCode("");
        const seconds = result.resendAfterSeconds;
        setResend({ until: Date.now() + seconds * 1000, seconds });
      }
      setStep(result);
    },
  });
  const unavailable = accept.error instanceof InvitationUnavailable ? accept.error : null;
  const preview = useQuery({
    queryKey: ["invitation-preview", token],
    queryFn: () => invitation<Preview>("preview", { token }),
    enabled: !accept.isPending && !unavailable && step?.step !== "complete" && step?.step !== "factor",
    retry: false,
    gcTime: 0,
  });
  const blocked = unavailable ?? preview.error;
  const target = preview.data;
  const email = step?.email ?? address ?? target?.email ?? "";
  const verifying = step?.step === "code";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (accept.isPending) return;
    const data = new FormData(event.currentTarget);
    accept.mutate({ email, code: verifying ? code : undefined,
      password: target?.requiresPassword ? String(data.get("password") ?? "") : undefined });
  }

  if (step?.step === "factor") return <DashboardSecurity pending app={step.factor} flow={{
    request: (action, payload) => invitation(`factor/${action}`, { token, email, ...payload }),
    complete: redirect => complete(email, redirect),
  }} />;
  return <SignInScreen title={verifying ? "メールを確認" : "ユーザー招待"}>
    {step?.step === "complete"
      ? <Banner role="status" status="success" title={`招待を承諾し、${email} でログインしました。`} />
      : blocked ? <Banner status="error" role="alert" title={blocked.message} />
      : !target ? <LoadingForm />
      : <form className="signin-form" onSubmit={submit}>
          {verifying ? <>
            <p className="wrap-anywhere text-sm" role="status">{email} に確認コードを送りました。5分以内に入力してください。</p>
            <FormTextInput value={code} onChange={setCode} label="6桁の確認コード" controlClassName="signin-control"
              htmlName="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
              pattern="[0-9]{6}" required hasAutoFocus />
          </> : <>
            <p className="wrap-anywhere text-sm">{target.organization
              ? `「${target.organization}」に参加して、${target.application} にログインします。`
              : `${target.application} への招待です。`}</p>
            {target.rule === "exact" ? <p className="break-all text-sm">{email}</p> : <>
              <FormTextInput controlClassName="signin-control" label="メールアドレス" htmlName="email" type="email"
                autoComplete="email" value={email} onChange={setAddress} maxLength={254} required isReadOnly={accept.isPending} />
              {target.rule === "domain" && <p className="wrap-anywhere text-sm text-(--color-text-secondary)">
                @{target.email.split("@")[1]} のメールアドレスで参加できます。
              </p>}
            </>}
          </>}
          {target.requiresPassword && <FormTextInput label="パスワード" htmlName="password" controlClassName="signin-control"
            type="password" autoComplete="current-password" maxLength={256} required />}
          {accept.error && <Banner status="error" role="alert" title={accept.error.message} />}
          <Button type="submit" variant="primary" isLoading={accept.isPending} isDisabled={accept.isPending}
            label={verifying ? "確認してログイン" : "招待を承諾してログイン"} />
          {verifying && <>
            <Button type="button" variant="ghost" isDisabled={accept.isPending || !!resend.seconds}
              label={resend.seconds ? `${resend.seconds}秒後に再送できます` : "確認コードを再送"}
              onClick={() => accept.mutate({ email })} />
            {target.rule !== "exact" && <Button type="button" variant="ghost" label="メールアドレスを変更"
              isDisabled={accept.isPending} onClick={() => { accept.reset(); setStep(undefined); }} />}
          </>}
        </form>}
  </SignInScreen>;
}
