import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Switch } from "@astryxdesign/core/Switch";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { environmentApi } from "./admin-api";
import { organizationsKey, type Organization } from "./organization-options";
import { DetailCard, DialogActions, DotStatus, ResourceDialog } from "./resource-ui";

type Policy = "requireSso" | "jitEnabled";

export function OrganizationSignIn({ org, canManage, policy }: { org: Organization; canManage: boolean; policy: Policy }) {
  const [open, setOpen] = useState(false);
  const jit = policy === "jitEnabled";
  const title = jit ? "Just-in-Time（JIT）プロビジョニング" : "組織のSSOポリシー";
  const label = jit ? "初回ログイン時にユーザーを作成する" : "組織へのアクセスにSSOを必須にする";
  const description = !org.sso ? "先にSSO接続を設定してください。"
    : !jit ? "この組織の権限を使うには、組織のSAML接続でのサインインが必要になります。"
    : org.originConnection ? "連携中のEntraテナントで初めて認証したユーザーをメンバーとして追加します。"
    : !org.domains.length ? "先に組織のドメインを登録してください。"
    : "登録ドメインのメールアドレスでSSOに成功したユーザーをメンバーとして追加します。";
  const canEnable = org.sso && (!jit || !!org.originConnection || org.domains.length > 0);
  const edit = canManage && (canEnable || org[policy]) &&
    <Button size="sm" variant="secondary" label={jit ? "JITを編集" : "SSOポリシーを編集"} aria-haspopup="dialog" onClick={() => setOpen(true)} />;
  return <DetailCard title={title} action={edit}>
    <div className="flex flex-wrap items-center gap-3">
      <DotStatus active={org.sso && org[policy]} />
      <span className="text-sm text-(--color-text-secondary)">{canEnable ? label : description}</span>
    </div>
    {open && <PolicyDialog org={org} policy={policy} title={title} label={label} description={description} close={() => setOpen(false)} />}
  </DetailCard>;
}

function PolicyDialog({ org, policy, title, label, description, close }: {
  org: Organization; policy: Policy; title: string; label: string; description: string; close: () => void;
}) {
  const [enabled, setEnabled] = useState(org[policy]);
  const query = useQueryClient();
  const toast = useToast();
  const save = useMutation({
    mutationFn: () => environmentApi("/organizations/" + org.id + "/sign-in-policy", "PUT", { [policy]: enabled }),
    async onSuccess() {
      await Promise.all([organizationsKey, ["admin-accounts"], ["admin-audit"], ["scoped-keys"]].map(queryKey =>
        query.invalidateQueries({ queryKey })));
      toast({ body: title + "を保存しました。" });
      close();
    },
  });
  function dismiss() { if (!save.isPending) close(); }
  const disabled = enabled === org[policy];
  return <ResourceDialog open width={550} title={title} description={description} onClose={dismiss} showClose={!save.isPending}>
    <form onSubmit={event => { event.preventDefault(); if (!disabled && !save.isPending) save.mutate(); }}>
      <div className="grid gap-4">
        <Switch label={label} labelPosition="end" value={enabled} onChange={setEnabled} isDisabled={save.isPending} />
        {policy === "requireSso" && enabled && !org.requireSso && <Banner status="warning" title="SSOを利用できないメンバーはこの組織の権限を利用できなくなります。" />}
        {save.error && <Banner status="error" role="alert" title={save.error.message} />}
      </div>
      <DialogActions onClose={dismiss} disabled={disabled} pending={save.isPending} />
    </form>
  </ResourceDialog>;
}
