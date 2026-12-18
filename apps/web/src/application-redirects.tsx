import { Badge } from "@astryxdesign/core/Badge";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { DropdownMenu, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { IconButton } from "@astryxdesign/core/IconButton";
import { InfoTip } from "@astryxdesign/core/InfoTip";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation } from "@tanstack/react-query";
import { CircleCheck, Ellipsis, Globe, Plus, SquarePen, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { parseClientUrls } from "../../api/src/domain/login-methods";
import { environmentApi } from "./admin-api";
import { adminListTable } from "./admin-list-table";
import type { Client } from "./applications";
import { FormTextInput } from "./form-text-input";
import { CopyValue, DialogActions, ResourceDialog } from "./resource-ui";

type Props = { client: Client; onSaved: () => Promise<void> };

export type AppSettingsProps = Props & { canManage: boolean };
const destinations = {
  redirectUris: ["リダイレクトURL", "認証後にアプリへ戻るURLです。ログイン開始時にURLを指定しない場合は既定のURLを使います。"],
  initiateLoginUrl: ["ログイン開始URL", "アプリでログインを開始するページです。招待後のURLが未設定の場合にも使います。"],
  signOutRedirectUris: ["ログアウト後のURL", "ログアウト後に戻るURLです。アプリが戻り先を指定しない場合は既定のURLを使います。"],
  signUpUrl: ["新規登録URL", "サインイン画面の「新規登録」から開くページです。"],
  invitationUrl: ["招待承諾後のURL", "招待の承諾と本人確認が完了した後に開くページです。管理画面からの招待は既定のアプリを使います。"],
  passwordResetUrl: ["パスワード再設定後のURL", "パスワードの再設定が完了した後に開くページです。"],
} as const;
function standardDestination(client: Client, field: keyof typeof destinations) {
  switch (field) {
    case "signUpUrl": return "招待から登録（ログイン画面の新規登録リンクは非表示）";
    case "invitationUrl": return client.initiateLoginUrl ? "ログイン開始URL · " + client.initiateLoginUrl : "Felix IdPの招待完了画面";
    case "passwordResetUrl": return "Felix IdPのログイン画面";
  }
}

type Destination = keyof typeof destinations;
type Multiple = "redirectUris" | "signOutRedirectUris" | "allowedOrigins";

export function UrlValues({ urls }: { urls: string[] }) {
  const [expanded, setExpanded] = useState(false);
  if (!urls.length) return <span className="text-(--color-text-secondary)">未設定</span>;
  return <div className={expanded ? "grid min-w-0 justify-items-start gap-2" : "flex flex-wrap items-center gap-1"}>
    {(expanded ? urls : urls.slice(0, 1)).map(uri => <CopyValue key={uri} value={uri} label="URL" wrap />)}
    {urls.length > 1 && <Button size="sm" variant="ghost" aria-expanded={expanded}
      label={expanded ? "折りたたむ" : `ほか${urls.length - 1}件`} onClick={() => setExpanded(!expanded)} />}
  </div>;
}

export function RedirectSettings({ client, canManage, onSaved }: AppSettingsProps) {
  const [editing, setEditing] = useState<Destination>();
  const close = () => setEditing(undefined);
  return <>
    <Card padding={0} className="resource-table redirect-table">
      <Table aria-label="リダイレクトURL" className={adminListTable}>
        <TableHeader className="max-md:sr-only"><TableRow>
          <TableHeaderCell className="w-60">種類</TableHeaderCell>
          <TableHeaderCell>値</TableHeaderCell>
          {canManage && <TableHeaderCell className="w-14"><span className="sr-only">操作</span></TableHeaderCell>}
        </TableRow></TableHeader>
        <TableBody>{(Object.keys(destinations) as Destination[]).map(field => {
          const [title, help] = destinations[field];
          const value = client[field];
          const urls = Array.isArray(value) ? value : value ? [value] : [];
          return <TableRow key={field}>
            <TableCell><span className="inline-flex items-center gap-1 md:whitespace-nowrap">{title}
              <InfoTip label={title + "について"} content={help} />
            </span></TableCell>
            <TableCell>{!urls.length && standardDestination(client, field)
              ? <span className="wrap-anywhere text-(--color-text-secondary)">{standardDestination(client, field)}</span>
              : <UrlValues urls={urls} />}</TableCell>
            {canManage && <TableCell><IconButton size="sm" variant="ghost" label={title + (urls.length ? "を編集" : "を追加")} aria-haspopup="dialog"
              icon={<SquarePen size={15} />} onClick={() => setEditing(field)} /></TableCell>}
          </TableRow>;
        })}</TableBody>
      </Table>
    </Card>
    {canManage && editing && (editing === "redirectUris" || editing === "signOutRedirectUris"
      ? <UrlListDialog client={client} field={editing} onSaved={onSaved} close={close} />
      : <DestinationDialog client={client} field={editing} onSaved={onSaved} close={close} />)}
  </>;
}

function DestinationDialog({ field, client, close, onSaved }: Props & {
  field: Exclude<Destination, Multiple>; close: () => void;
}) {
  const toast = useToast();
  const [label, description] = destinations[field];
  const [url, setUrl] = useState(client[field] ?? "");
  const input = useRef<HTMLInputElement>(null);
  const standard = standardDestination(client, field);
  const [custom, setCustom] = useState(!standard || !!client[field]);
  const value = custom && url.trim() || null;
  const disabled = value === client[field] || (!!standard && custom && !value);
  const save = useMutation({
    mutationFn: () => environmentApi(`/clients/${encodeURIComponent(client.id)}`, "PATCH", { [field]: value }),
    async onSuccess() {
      await onSaved();
      toast({ body: label + "を保存しました。", uniqueID: "application-url-saved", collisionBehavior: "overwrite" });
      close();
    },
  });
  function dismiss() { if (!save.isPending) close(); }
  return <ResourceDialog open title={label + "を編集"} description={description} width={540} firstField={custom ? input : undefined}
    showClose={!save.isPending} onClose={dismiss}>
    <form onSubmit={event => { event.preventDefault(); if (!save.isPending && !disabled) save.mutate(); }}>
      <div className="grid gap-3">
        {standard && <RadioList label="遷移先" size="sm" isLabelHidden isDisabled={save.isPending}
          value={custom ? "custom" : "standard"} onChange={choice => {
            setCustom(choice === "custom");
            if (choice === "custom") requestAnimationFrame(() => input.current?.focus());
          }}>
          <RadioListItem label="標準の設定を使用" description={standard} value="standard" />
          <RadioListItem label="URLを指定" value="custom" />
        </RadioList>}
        <FormTextInput label={label} isLabelHidden={!!standard} ref={input} maxLength={320} value={url} onChange={setUrl}
          placeholder="https://example.com/" isDisabled={save.isPending || !custom} />
        {!standard && client[field] && <p className="text-sm text-(--color-text-secondary)">空欄で保存すると設定を解除します。</p>}
        {save.error && <Banner role="alert" status="error" title={save.error.message} />}
      </div>
      <DialogActions onClose={dismiss} disabled={disabled} pending={save.isPending} />
    </form>
  </ResourceDialog>;
}

export function UrlListDialog({ client, onSaved, field, close }: Props & { field: Multiple; close: () => void }) {
  const originOnly = field === "allowedOrigins";
  const required = field === "redirectUris";
  const [label, help] = originOnly ? ["許可するオリジン", "アプリがブラウザーからアクセスする際に許可するオリジンです。パスやワイルドカードは使えません。"] : destinations[field];
  const title = label + (client[field].length ? "を編集" : "を追加");
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [urls, setUrls] = useState(client[field]);
  const [editing, setEditing] = useState<number>();
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const changed = urls.length !== client[field].length || urls.some((url, i) => url !== client[field][i]);
  const canSave = changed && (!required || urls.length > 0) && editing === undefined && !draft.trim();
  const full = editing === undefined && urls.length >= 10;
  const editingUrl = editing === undefined ? undefined : urls[editing];
  const save = useMutation({
    mutationFn: () => environmentApi(`/clients/${encodeURIComponent(client.id)}`, "PATCH", { [field]: urls }),
    async onSuccess() {
      await onSaved();
      toast({ body: label + "を保存しました。", uniqueID: "application-url-saved", collisionBehavior: "overwrite" });
      close();
    },
  });
  function dismiss() { if (!save.isPending) close(); }
  function edit(index?: number) {
    setEditing(index);
    setDraft(index === undefined ? "" : urls[index]);
    setError("");
    input.current?.focus();
  }
  function add() {
    if (full || !draft.trim() || draft.trim() === editingUrl || save.isPending) return;
    const url = parseClientUrls([draft.trim()], new URL(window.location.origin), originOnly ? "origin" : "redirect")?.[0];
    if (!url || url.length > 320) return setError(originOnly
      ? "パスやワイルドカードを含まない有効なオリジンを入力してください。"
      : "有効なURLを入力してください。");
    if (urls.some((item, i) => i !== editing && item === url)) return setError("このURLはすでに登録されています。");
    setUrls(editing === undefined ? [...urls, url] : urls.map((item, i) => i === editing ? url : item));
    edit();
  }

  return <ResourceDialog open width={680} title={title} onClose={dismiss} showClose={!save.isPending} firstField={input}
    description={help + " 最大10件まで登録できます。"}>
    <form onSubmit={event => { event.preventDefault(); if (canSave && !save.isPending) save.mutate(); }}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        <div className="flex items-end gap-2 resource-url-input">
          <FormTextInput ref={input} label={label} maxLength={320} value={draft}
            placeholder={originOnly ? "https://example.com" : "https://example.com/callback"} containerClassName="min-w-0 flex-1"
            isDisabled={full || save.isPending} onChange={value => { setDraft(value); setError(""); }} onEnter={add}
            onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} />
          <Button type="button" size="sm" variant="secondary" icon={editing === undefined ? <Plus size={15} /> : undefined} label={editing === undefined ? "追加" : "更新"}
            isDisabled={!draft.trim() || draft.trim() === editingUrl || full || save.isPending} onClick={add} />
        </div>
        {error && <Banner role="alert" status="error" title={error} />}
        {editing !== undefined && <Button type="button" size="sm" variant="ghost" label="編集を取り消す" onClick={() => edit()} />}
        <div className="resource-destinations">
          {!urls.length ? <div className="flex min-h-36 flex-col items-center justify-center gap-2 text-sm text-(--color-text-secondary)">
            <Globe size={20} aria-hidden="true" />
            {originOnly ? "オリジンはありません" : "URLはありません"}
          </div> : <ul className="min-w-0 divide-y divide-(--color-border)">{urls.map((uri, i) =>
          <li className="flex min-w-0 flex-wrap items-center gap-2 px-3 py-2" key={uri}>
            <div className="min-w-0 flex-1"><CopyValue value={uri} label="URL" wrap /></div>
            {!originOnly && i === 0 && <Badge label="既定" variant="neutral" />}
            <DropdownMenu presentation="popover" alignment="end" renderTrigger={props =>
              <IconButton type="button" size="sm" variant="ghost" {...props} icon={<Ellipsis size={16} />}
                isDisabled={save.isPending || editing !== undefined || !!draft.trim()} label={`URL ${i + 1}の操作`} />}>
              {!originOnly && i !== 0 && <DropdownMenuItem label="既定に設定" icon={<CircleCheck size={15} />}
                onClick={() => setUrls([uri, ...urls.filter(item => item !== uri)])} />}
              <DropdownMenuItem label="編集" onClick={() => edit(i)} />
              <DropdownMenuItem label="削除" variant="destructive" icon={<Trash2 size={15} />} isDisabled={!originOnly && i === 0 && (required || urls.length > 1)} onClick={() => { setUrls(urls.filter(item => item !== uri)); setError(""); }} />
            </DropdownMenu>
          </li>)}</ul>}
        </div>
        {required && !urls.length && !client.draft && <p className="text-sm">保存するには1件以上のURLが必要です。</p>}
        {save.error && <Banner role="alert" status="error" title={save.error.message} />}
      </div>
      <DialogActions onClose={dismiss} disabled={!canSave} pending={save.isPending} submit="変更を保存" />
    </form>
  </ResourceDialog>;
}
