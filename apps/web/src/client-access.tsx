import { ListError } from "./list-controls";
import { Banner } from "@astryxdesign/core/Banner";
import { TextInput } from "@astryxdesign/core/TextInput";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { Selector } from "@astryxdesign/core/Selector";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { DialogActions, ResourceDialog } from "./resource-ui";
import { environmentApi } from "./admin-api";
import { fetchOrganizationOptions, organizationOptionsKey } from "./organization-options";

export const accessLabels = {
  all: "全ユーザー",
  members: "指定組織の全員",
  admins: "指定組織の管理者のみ",
};
type Mode = keyof typeof accessLabels;
export type ClientAccess = { accessMode: Mode; allowedOrganizations: { organizationId: string }[] };

export function ClientAccessDialog({ client, onClose, onSave }: {
  client: ClientAccess & { id: string; name: string };
  onClose: () => void;
  onSave: () => void;
}) {
  const [mode, setMode] = useState(client.accessMode);
  const [ids, setIds] = useState(() => client.allowedOrganizations.map(item => item.organizationId));
  const [search, setSearch] = useState("");
  const restricted = mode !== "all";
  const organizations = useQuery({ queryKey: organizationOptionsKey, queryFn: fetchOrganizationOptions, enabled: restricted });
  const filtered = organizations.data?.filter(org => org.name.toLowerCase().includes(search.trim().toLowerCase()));
  const save = useMutation({
    mutationFn: () => environmentApi(`/clients/${encodeURIComponent(client.id)}`, "PATCH",
      { accessMode: mode, organizationIds: restricted ? ids : [] }),
    onSuccess: onSave,
  });
  const unchanged = mode === client.accessMode && (!restricted || (ids.length === client.allowedOrganizations.length
    && client.allowedOrganizations.every(item => ids.includes(item.organizationId))));
  const invalid = unchanged || (restricted && (!ids.length || !organizations.isSuccess));
  function close() { if (!save.isPending) onClose(); }
  return <ResourceDialog open title="アクセス制御" description={client.name} width={540} onClose={close} showClose={!save.isPending}>
    <form onSubmit={event => { event.preventDefault(); if (!invalid && !save.isPending) save.mutate(); }}>
    <div className="space-y-4 text-sm">
      <Selector label="サインインを許可するユーザー" value={mode} placement="below" isDisabled={save.isPending}
        options={Object.entries(accessLabels).map(([value, label]) => ({ value, label }))}
        onChange={value => setMode(value as Mode)} />
      {restricted && <fieldset disabled={save.isPending} className="space-y-2">
        <legend className="mb-2 font-semibold">対象組織（{ids.length}件選択）</legend>
        <TextInput type="search" label="組織を検索" isLabelHidden placeholder="組織名で検索" value={search} onChange={setSearch} />
        {organizations.isPending ? <Skeleton width="100%" height={80} /> : organizations.error
          ? <ListError query={organizations} title="組織を読み込めませんでした。" />
          : <div className="max-h-52 divide-y divide-(--color-border) overflow-y-auto">
            {!filtered?.length && <p className="py-3 text-(--color-text-secondary)">該当する組織がありません。</p>}
            {filtered?.map(({ id, name }) => <CheckboxInput key={id} label={name} value={ids.includes(id)}
              onChange={checked => setIds(checked ? [...ids, id] : ids.filter(item => item !== id))} />)}
          </div>}
      </fieldset>}
      <p className="text-(--color-text-secondary)">変更すると、このアプリの既存のユーザートークンは失効します。</p>
      {save.error && <Banner status="error" role="alert" title={save.error.message} />}
    </div>
    <DialogActions onClose={close} pending={save.isPending} disabled={invalid} />
    </form>
  </ResourceDialog>;
}
