import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { DropdownMenu, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { IconButton } from "@astryxdesign/core/IconButton";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { useToast } from "@astryxdesign/core/Toast";
import { MultiSelector } from "@astryxdesign/core/MultiSelector";
import { Switch } from "@astryxdesign/core/Switch";
import { TextArea } from "@astryxdesign/core/TextArea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Box, Ellipsis } from "lucide-react";
import { useRef, useState } from "react";
import { environmentApi } from "./admin-api";
import { adminListTable } from "./admin-list-table";
import { FormTextInput } from "./form-text-input";
import { builtInRole, permissionPattern, rolePattern } from "../../api/src/domain/organization-membership";
import { ListFilter } from "./list-filter";
import { CreateButton, ListError, ListPagination, ListSearch } from "./list-controls";
import { useListPosition } from "./list-position";
import { organizationsKey, useOrganization, type CustomRole, type Organization, type OrganizationRef } from "./organization-options";
import { CopyValue, DialogActions, ResourceDialog, ResourceEmpty, useResourceLink } from "./resource-ui";

export const roleLabels = { member: "メンバー", admin: "管理者" };
const roles = [
  { slug: "member", summary: "既定のロール", access: "全員に許可されたアプリ",
    description: "この組織の全員に許可されたアプリにサインインできます。" },
  { slug: "admin", summary: "組織の管理者", access: "管理者限定アプリを含む",
    description: "メンバーの権限に加え、この組織の管理者限定アプリにもサインインできます。" },
] as const;

export function roleName(org: OrganizationRef) {
  return org.roleName || (org.role === "admin" ? roleLabels.admin : org.role === "member" || !org.role ? roleLabels.member : org.role);
}

type RoleEdit = { type: "add" } | { type: "edit" | "remove"; role: CustomRole };
export function OrganizationRoles({ org, canManage }: { org: Organization; canManage: boolean }) {
  const [action, setAction] = useState<RoleEdit>();
  const [kind, setKind] = useState("");
  const { page, setPage, text: filter, setText: setFilter } = useListPosition("roles:" + org.id, [kind]);
  const organization = org.id;
  const link = useResourceLink();
  const entries = [
    ...roles.map(role => ({ ...role, name: roleLabels[role.slug], custom: null })),
    ...(org.customRoles ?? []).map(role => ({ ...role, summary: role.description, custom: role,
      access: role.permissions.join(", ") || "メンバーと同じ" })),
  ];
  const matches = entries.filter(({ slug, name, custom }) =>
    (!kind || kind === (custom ? "custom" : "builtIn")) && (name + " " + slug).toLowerCase().includes(filter.trim().toLowerCase()));
  const current = Math.max(1, Math.min(page, Math.ceil(matches.length / 20)));
  const visible = matches.slice((current - 1) * 20, current * 20);
  return <>
    <div className="resource-toolbar">
      <ListSearch label="ロール名・スラッグで検索" value={filter} onChange={value => { setFilter(value); setPage(1); }} />
      <ListFilter label="ロール種別" value={kind} icon={Box} options={{ "": "すべてのロール", builtIn: "標準", custom: "カスタム" }}
        onChange={value => { setKind(value); setPage(1); }} />
      {(filter || kind) && <Button size="sm" variant="ghost" label="クリア" onClick={() => { setFilter(""); setKind(""); setPage(1); }} />}
      {canManage && <div className="ml-auto"><CreateButton label="ロールを作成" onClick={() => setAction({ type: "add" })} /></div>}
    </div>
    {!visible.length ? <Card padding={0} className="resource-table"><ResourceEmpty icon={Box} title="一致するロールはありません。" /></Card> :
      <Card padding={0} className="resource-table role-table">
        <Table aria-label="ロール" className={adminListTable}>
          <TableHeader><TableRow>
            <TableHeaderCell scope="col" className="w-[35%]">名前</TableHeaderCell>
            <TableHeaderCell scope="col" className="w-[18%] xl:w-[28%]">スラッグ</TableHeaderCell>
            <TableHeaderCell scope="col">権限</TableHeaderCell>
            <TableHeaderCell scope="col" className="w-36 xl:w-[16%]"><span className="sr-only">操作</span></TableHeaderCell>
          </TableRow></TableHeader>
          <TableBody>{visible.map(({ slug, summary, access, description, name, custom }) => <TableRow key={slug}>
            <TableCell>
              <div className="flex items-center gap-3">
                <Box aria-hidden="true" size={16} className="shrink-0 text-(--color-text-secondary)" />
                <div className="min-w-0 wrap-anywhere"><div className="font-medium">{name}</div>
                  <div className="text-xs text-(--color-text-secondary)">{summary}</div></div>
              </div>
            </TableCell>
            <TableCell><CopyValue value={slug} label={name + "のスラッグ"} wrap /></TableCell>
            <TableCell><span className="wrap-anywhere" title={description}>{access}</span></TableCell>
            <TableCell>
              <div className="flex items-center justify-end gap-2">
                {slug === "member" && <Badge label="デフォルト" variant="neutral" />}
                <DropdownMenu presentation="popover" alignment="end"
                  renderTrigger={props => <IconButton {...props} label={name + "の操作"} size="sm" variant="ghost" icon={<Ellipsis size={16} />} />}>
                  {custom && canManage && <DropdownMenuItem label="ロールを編集" onClick={() => setAction({ type: "edit", role: custom })} />}
                  <DropdownMenuItem label="ユーザーを表示" {...link({ section: "organizations", organization, tab: "people", role: slug })} />
                  {custom && canManage && <DropdownMenuItem variant="destructive" label="ロールを削除" onClick={() => setAction({ type: "remove", role: custom })} />}
                </DropdownMenu>
              </div>
            </TableCell>
          </TableRow>)}</TableBody>
        </Table>
      </Card>}
    <ListPagination page={current} hasMore={current * 20 < matches.length} onPageChange={setPage} />
    {action && <RoleDialog action={action} org={org} close={() => setAction(undefined)} />}
  </>;
}

function RoleDialog({ action, org, close }: { action: RoleEdit; org: Organization; close: () => void }) {
  const organization = org.id;
  const input = useRef<HTMLInputElement>(null);
  const [more, setMore] = useState(false);
  const original = action.type === "add" ? null : action.role;
  const remove = action.type === "remove";
  const assigned = original ? original._count.members + original._count.externalMembers : 0;
  const [name, setName] = useState(original?.name ?? "");
  const [slug, setSlug] = useState(original?.slug ?? "");
  const [description, setDescription] = useState(original?.description ?? "");
  const [permissions, setPermissions] = useState(original?.permissions ?? []);
  const choices = [...new Set([...(org.customRoles ?? []).flatMap(role => role.permissions), ...permissions])].sort();
  const invalidPermissions = permissions.length > 32 || permissions.some(permission => !permissionPattern.test(permission));
  const invalidSlug = !rolePattern.test(slug) || builtInRole(slug);
  const query = useQueryClient();
  const toast = useToast();
  const invalid = remove ? assigned > 0 : !name.trim() || invalidSlug || invalidPermissions;
  const save = useMutation({
    mutationFn: () => environmentApi("/organizations/" + organization + "/roles" + (original ? "/" + original.slug : ""),
      remove ? "DELETE" : original ? "PATCH" : "POST", remove ? undefined : { slug, name, description, permissions }),
    async onSuccess() {
      toast({ uniqueID: "role-saved", collisionBehavior: "overwrite", body: remove ? "ロールを削除しました。" : "ロールを保存しました。" });
      await Promise.all([organizationsKey, ["admin-accounts"], ["scoped-keys"], ["admin-audit"]].map(queryKey =>
        query.invalidateQueries({ queryKey })));
      if (original || !more) return close();
      setName("");
      setSlug("");
      setDescription("");
      setPermissions([]);
      requestAnimationFrame(() => input.current?.focus());
    },
  });
  function dismiss() { if (!save.isPending) close(); }
  return <ResourceDialog open width={540} title={remove ? "ロールを削除" : original ? "ロールを編集" : "ロールを作成"}
    description={remove ? undefined : "組織で使用するロールの詳細と権限を設定します。"}
    onClose={dismiss} showClose={!save.isPending}>
    <form onSubmit={event => { event.preventDefault(); if (!invalid && !save.isPending) save.mutate(); }}>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
        {remove ? <p className="wrap-anywhere text-sm">{assigned > 0
          ? `「${name}」は${assigned}人に割り当てられています。先に他のロールに変更してください。`
          : `「${name}」を削除します。この操作は取り消せません。`}</p> : <>
          <FormTextInput ref={input} label="名前" value={name} onChange={setName} placeholder="請求管理者" required maxLength={80} isDisabled={save.isPending} />
          <FormTextInput label="スラッグ" value={slug} onChange={setSlug} required maxLength={64} isDisabled={!!original || save.isPending}
            placeholder="org-billing-manager" description="コードから参照する識別子です。作成後は変更できません。" />
          {slug && invalidSlug && <p className="text-sm" role="alert">英小文字で始め、英小文字・数字・ハイフン・下線を使用してください。memberとadminは予約されています。</p>}
          <TextArea label="説明" rows={3} value={description} onChange={setDescription} htmlMaxLength={256} isDisabled={save.isPending}
            placeholder="請求書の閲覧や更新ができます。" />
          <MultiSelector label="権限" value={permissions} options={choices.map(value => ({ value, label: value }))}
            hasSearch hasCreate triggerDisplay="badges" hasClear isDisabled={save.isPending}
            onChange={setPermissions} placeholder="権限を検索または追加" searchPlaceholder="例：orders:read"
            description="この組織で使われている権限を検索するか、新しい権限名を入力します（最大32件）。"
            emptyText="権限名を入力して追加できます。" emptySearchText="一致する権限はありません。" />
          {invalidPermissions && <p className="text-sm" role="alert">{permissions.length > 32 ? "権限は32件以内で指定してください。"
            : "権限は英小文字で始め、英小文字・数字・ピリオド・コロン・ハイフン・下線で64文字以内にしてください。"}</p>}
        </>}
        {save.error && <Banner role="alert" status="error" title={save.error.message} />}
      </div>
      <DialogActions onClose={dismiss} pending={save.isPending} danger={remove} disabled={invalid}
        start={!original && <Switch label="続けて作成" size="sm" labelPosition="end" value={more} onChange={setMore} isDisabled={save.isPending} />}
        submit={remove ? "削除する" : original ? "変更を保存" : "ロールを作成"} />
    </form>
  </ResourceDialog>;
}

const actions = {
  remove: ["組織から削除", "この組織への所属を解除します。ユーザーのアカウントは残ります。"],
  enable: ["メンバーを有効化", "以前のロールで組織へのアクセスを再開します。失効したキーは再発行が必要です。"],
  disable: ["メンバーを無効化", "この組織へのアクセスを停止し、ユーザーのIdPセッションを終了します。他の組織への所属は維持されます。"],
  role: ["ロールを編集", ""],
} as const;
export type MemberAction = keyof typeof actions;

export function MembershipDialog({ org, subject, label, action, onSave, onClose }: {
  org: OrganizationRef; subject: string; label: string; action: MemberAction; onSave: () => void; onClose: () => void;
}) {
  const current = org.role ?? "member";
  const [role, setRole] = useState(current);
  const [title, message] = actions[action];
  const details = useOrganization(action === "role" ? org.id : undefined);
  const unchanged = action === "role" && (role === current || !details.data);
  const save = useMutation({
    mutationFn: () => environmentApi(`/organizations/${org.id}/membership`, "POST",
      action === "remove" ? { subject, member: false } : action === "role" ? { subject, role } : { subject, active: action === "enable" }),
    onSuccess: onSave,
  });
  function close() { if (!save.isPending) onClose(); }
  return <ResourceDialog open title={title} width={540} onClose={close}
    description={<span className="wrap-anywhere">{label} · {org.name}</span>} showClose={!save.isPending}>
    <form onSubmit={event => { event.preventDefault(); if (!unchanged && !save.isPending) save.mutate(); }}>
      {action !== "role" ? <p className="text-sm">{message}</p> : details.isError ?
        <ListError title="ロールを読み込めませんでした。" query={details} /> :
        <RadioList label="ロール" size="sm" controlClassName="resource-role-options" isLabelHidden isDisabled={save.isPending || !details.data} value={role} onChange={setRole}>
          {[...roles.map(item => ({ ...item, name: roleLabels[item.slug] })), ...(details.data?.customRoles ?? [])].map(item =>
            <RadioListItem key={item.slug} value={item.slug} label={item.name} description={item.description || item.slug}
              className="resource-role-option" endContent={item.slug === "member" ? <Badge variant="neutral" label="既定" /> : undefined} />)}
        </RadioList>}
      {save.error && <Banner status="error" role="alert" title={save.error.message} />}
      <DialogActions onClose={close} pending={save.isPending} danger={action === "remove" || action === "disable"}
        disabled={unchanged} submit={action === "role" ? "変更を保存" : title} />
    </form>
  </ResourceDialog>;
}
