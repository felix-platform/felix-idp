import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { IconButton } from "@astryxdesign/core/IconButton";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { environmentApi } from "./admin-api";
import { FormTextInput } from "./form-text-input";
import { DetailCard, DialogActions, Fields, ResourceDialog } from "./resource-ui";

export function MetadataCard({ metadata = {}, path, queryKey, canManage }: {
  metadata?: Record<string, string>; path: string; queryKey: string[]; canManage: boolean;
}) {
  const query = useQueryClient();
  const toast = useToast();
  const [items, setItems] = useState<{ key: string; value: string; id: string }[]>();
  const blank = () => ({ key: "", value: "", id: crypto.randomUUID() });
  const save = useMutation({
    mutationFn: (metadata: Record<string, string>) => environmentApi(path, "PATCH", { metadata }),
    async onSuccess() {
      await query.invalidateQueries({ queryKey });
      void query.invalidateQueries({ queryKey: ["admin-audit"] });
      setItems(undefined);
      toast({ body: "メタデータを更新しました。" });
    },
  });
  function open() {
    save.reset();
    const entries = Object.entries(metadata).map(([key, value]) => ({ ...blank(), key, value }));
    setItems(entries.length ? entries : [blank()]);
  }
  function close() { if (!save.isPending) setItems(undefined); }
  const keys = items?.map(item => item.key.trim()) ?? [];
  const entered = keys.filter(Boolean);
  const duplicate = entered.length !== new Set(entered).size;
  const values = Object.fromEntries((items ?? []).map(({ key, value }) => [key.trim(), value]));
  // The dashboard API caps the complete UTF-8 request body at 4 KiB.
  const bytes = new TextEncoder().encode(JSON.stringify({ metadata: values })).byteLength;
  const unchanged = keys.length === Object.keys(metadata).length && keys.every(key => values[key] === metadata[key]);
  const invalid = duplicate || keys.includes("") || bytes > 4096 || unchanged;
  return <DetailCard title="メタデータ" action={canManage &&
    <Button size="sm" variant="secondary" label="メタデータを編集" onClick={open} />}>
    {Object.keys(metadata).length ? <Fields values={metadata} /> : <p>任意の情報をキーと値のペアで保存できます。</p>}
    {items && <ResourceDialog open title="メタデータを編集" description="キーと値のペアを20件まで保存できます。機密情報は入力しないでください。"
      width={600} onClose={close} showClose={!save.isPending}>
      <form onSubmit={event => {
        event.preventDefault();
        if (!save.isPending && !invalid) save.mutate(values);
      }}>
        <fieldset className="space-y-3" disabled={save.isPending}>
          {items.map(({ key, value, id }, index) => <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)_auto] items-end gap-2" key={id}>
            <FormTextInput label="キー" isLabelHidden={index > 0} placeholder="キー" maxLength={64} required value={key} onChange={key => setItems(items.map(i => i.id === id ? { ...i, key } : i))} />
            <FormTextInput label="値" isLabelHidden={index > 0} placeholder="値" maxLength={500} value={value} onChange={value => setItems(items.map(i => i.id === id ? { ...i, value } : i))} />
            <IconButton type="button" isDisabled={!key && !value && items.length === 1 && !Object.keys(metadata).length}
              label={index + 1 + "行目を削除"} variant="ghost" icon={<Trash2 size={16} />}
              onClick={() => setItems(items.filter(item => item.id !== id))} />
          </div>)}
          {bytes > 3500 && <p className="text-xs text-(--color-text-secondary)">データサイズ　{bytes.toLocaleString("ja-JP")} / 4,096 バイト</p>}
          {bytes > 4096 && <Banner status="error" role="alert" title="保存できるサイズを超えています。キーまたは値を短くしてください。" />}
          {duplicate && <Banner status="error" title="キーが重複しています。" />}
          {save.isError && <Banner status="error" title={save.error.message} />}
        </fieldset>
        <DialogActions pending={save.isPending} disabled={invalid} onClose={close} start={
          <Button type="button" variant="ghost" size="sm" icon={<Plus size={15} />} label="行を追加"
            isDisabled={items.length >= 20 || save.isPending} onClick={() => setItems([...items, blank()])} />} />
      </form>
    </ResourceDialog>}
  </DetailCard>;
}
