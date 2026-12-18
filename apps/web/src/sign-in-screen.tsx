import { FormTextInput } from "./form-text-input";
import { Banner } from "@astryxdesign/core/Banner";
import { Divider } from "@astryxdesign/core/Divider";
import { Heading } from "@astryxdesign/core/Heading";
import { issuerPath } from "./issuer-path";
import { Button } from "@astryxdesign/core/Button";
import { Building2 } from "lucide-react";
import { useState, type ReactNode } from "react";

import { LocalLogin, type AuthResult, type LoginMethod, LastUsedBadge } from "./email-login";
import { rememberDashboardPage } from "./dashboard-return";
import googleLogo from "./google-logo.png";
import microsoftLogo from "./microsoft-logo.png";

export type LoginMethods = {
  email: boolean;
  password: boolean;
  reset: boolean;
  google: boolean;
  microsoft: boolean;
  saml?: boolean;
  signUpUrl?: string | null;
  lastUsed?: LoginMethod;
};

export function SignInScreen({ title, children }: {
  title: string;
  children: ReactNode;
}) {
  return (
    <main className="signin-page">
      <div className="signin-column">
        <Heading level={1} className="signin-heading">{title}</Heading>
        <div className="signin-content">{children}</div>
      </div>
    </main>
  );
}

const providers = [
  { name: "google", label: "Google" },
  { name: "microsoft", label: "Microsoft" },
  { name: "saml", label: "SSO" },
] as const;

function ProviderIcon({ name }: { name: typeof providers[number]["name"] }) {
  if (name === "saml") return <Building2 size={16} aria-hidden="true" />;
  return <img src={name === "google" ? googleLogo : microsoftLogo} alt="" width={16} height={16} className="size-4 object-contain" />;
}

export function SignInMethods({ methods, admin = false, onSignIn }: {
  methods: LoginMethods;
  admin?: boolean;
  onSignIn: (result: AuthResult) => void;
}) {
  const [email, setEmail] = useState("");
  const [invalid, setInvalid] = useState(false);
  const address = { value: email, onChange(value: string) { setEmail(value); setInvalid(false); } };
  const local = methods.email || methods.password;
  const base = admin ? "/admin/api" : issuerPath + "/sign-in";
  const external = providers.filter(({ name }) => methods[name]);
  if (!local && !external.length) return <Banner status="error" role="alert" title="利用できるログイン方式がありません。管理者にお問い合わせください。" />;

  return (
    <>
      {local && <LocalLogin address={address} endpoint={`${base}/email`} passwordEndpoint={admin ? "/admin/api/session" : base + "/password"}
        email={methods.email} password={methods.password} reset={methods.reset} lastUsed={methods.lastUsed} onSignIn={onSignIn} />}
      {local && external.length > 0 && <Divider label="または" />}
      {external.length > 0 && <div className="signin-providers">
        {external.map(({ name, label }) => (
          <form key={name} method="post" action={`${base}/${name}`} className="signin-form"
            onSubmit={event => {
              if (admin) return rememberDashboardPage();
              if (name !== "saml" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return;
              event.preventDefault();
              setInvalid(true);
              event.currentTarget.closest("main")?.querySelector<HTMLInputElement>('input[name="email"]')?.focus();
            }}>
            {name === "saml" && !admin && <>
              {local ? <input type="hidden" name="email" value={email.trim()} /> :
                <FormTextInput {...address} htmlName="email" type="email" label="メールアドレス"
                  autoComplete="email" maxLength={254} required controlClassName="signin-control" />}
              {invalid && <Banner role="alert" status="error" title="勤務先のメールアドレスを入力してください。" />}
            </>}
            <Button
              type="submit"
              size="lg"
              variant="secondary"
              className="signin-action"
              icon={<ProviderIcon name={name} />}
              endContent={methods.lastUsed === name && <LastUsedBadge />}
              label={`${label}で続行`}
            />
          </form>
        ))}
      </div>}
      {!admin && methods.signUpUrl && <a className="text-center text-sm underline underline-offset-4" referrerPolicy="no-referrer"
        href={methods.signUpUrl}>新規登録</a>}
    </>
  );
}
