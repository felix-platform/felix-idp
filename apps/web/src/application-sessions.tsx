import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Selector } from "@astryxdesign/core/Selector";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { environmentApi } from "./admin-api";
import { UrlListDialog, UrlValues, type AppSettingsProps } from "./application-redirects";
import { FormTextInput } from "./form-text-input";
import { DetailCard, DialogActions, Fields, ResourceDialog } from "./resource-ui";

const units = [{ label: "日", value: "86400" }, { label: "時間", value: "3600" },
  { label: "分", value: "60" }, { label: "秒", value: "1" }];
const durations = {
  maxSessionSeconds: ["セッションの有効期間", "5分〜30日"],
  accessTokenSeconds: ["アクセストークンの有効期間", "既定値"],
  idleTimeoutSeconds: ["無操作タイムアウト", "無効"],
} as const;
type Field = keyof typeof durations;
const keys = Object.keys(durations) as Field[];

function interval(seconds: number | null) {
  const unit = units.find(item => seconds && seconds % Number(item.value) === 0) ?? units[2];
  return { amount: seconds ? String(seconds / Number(unit.value)) : "", unit: unit.value, label: unit.label };
}

export function SessionSettings(props: AppSettingsProps) {
  const { client, canManage } = props;
  const [dialog, setDialog] = useState<"duration" | "origins">();
  const close = () => setDialog(undefined);
  return <>
    <DetailCard title="セッション" action={canManage && <Button size="sm" variant="secondary" label="有効期間を編集" onClick={() => setDialog("duration")} />}>
      <Fields values={Object.fromEntries(keys.map(field => {
        const { amount, label } = interval(client[field]);
        return [durations[field][0], amount ? amount + label : field === "idleTimeoutSeconds" ? "無効" : "既定値"];
      }))} />
      <p>無操作時間はこのアプリからIdPへの認証・トークン検証を基準に計測します。</p>
    </DetailCard>
    <DetailCard title="CORS" action={canManage && <Button size="sm" variant="secondary" label="オリジンを編集" onClick={() => setDialog("origins")} />}>
      <Fields values={{ 許可するオリジン: <UrlValues urls={client.allowedOrigins} /> }} />
    </DetailCard>
    {dialog === "origins" && <UrlListDialog {...props} field="allowedOrigins" close={close} />}
    {dialog === "duration" && <DurationDialog {...props} close={close} />}
  </>;
}

function DurationDialog({ client, onSaved, close }: AppSettingsProps & { close: () => void }) {
  const toast = useToast();
  const [values, setValues] = useState(() => Object.fromEntries(keys.map(field => [field, interval(client[field])])));
  const seconds = (field: Field) => values[field].amount === "" ? null : Number(values[field].amount) * Number(values[field].unit);
  const changed = keys.some(field => seconds(field) !== client[field]);
  const max = seconds("maxSessionSeconds") ?? 0;
  const invalid = keys.some(field => {
    const value = seconds(field);
    const min = field === "maxSessionSeconds" ? 300 : 60;
    const limit = field === "maxSessionSeconds" ? 2592000 : field === "accessTokenSeconds" ? Math.min(max, 86400) : max;
    return value === null ? field === "maxSessionSeconds" : !/^\d+$/.test(values[field].amount) || value < min || value > limit;
  });
  const save = useMutation({
    mutationFn: () => environmentApi(`/clients/${encodeURIComponent(client.id)}`, "PATCH",
      Object.fromEntries(keys.map(field => [field, seconds(field)]))),
    async onSuccess() {
      await onSaved();
      toast({ body: "セッション設定を保存しました。" });
      close();
    },
  });
  const dismiss = () => { if (!save.isPending) close(); };
  return <ResourceDialog open width={540} title="セッションの有効期間を編集" onClose={dismiss} showClose={!save.isPending}
    description="セッションは5分〜30日です。トークンと無操作の期限は1分以上でセッションの範囲内、トークンは最長24時間です。">
    <form onSubmit={event => { event.preventDefault(); if (changed && !invalid && !save.isPending) save.mutate(); }}>
      <div className="grid gap-4">
        {keys.map(field => <div key={field} className="grid grid-cols-[minmax(0,6rem)_minmax(0,7rem)] items-end gap-x-2 gap-y-1">
          <p className="col-span-2 text-sm font-medium">{durations[field][0]}{field !== "maxSessionSeconds" && "（任意）"}</p>
          <FormTextInput label={durations[field][0]} isLabelHidden placeholder={durations[field][1]} value={values[field].amount} maxLength={7}
            inputMode="numeric" pattern="[0-9]+" required={field === "maxSessionSeconds"} isDisabled={save.isPending}
            onChange={amount => setValues({ ...values, [field]: { ...values[field], amount } })} />
          <Selector label={durations[field][0] + "の単位"} isLabelHidden value={values[field].unit} options={units} isDisabled={save.isPending}
            onChange={unit => setValues({ ...values, [field]: { ...values[field], unit } })} />
        </div>)}
        {invalid && <Banner status="error" role="alert" title="セッションは5分〜30日です。各項目の範囲と単位を確認してください。" />}
        {save.error && <Banner status="error" role="alert" title={save.error.message} />}
      </div>
      <DialogActions onClose={dismiss} pending={save.isPending} disabled={invalid || !changed} />
    </form>
  </ResourceDialog>;
}
