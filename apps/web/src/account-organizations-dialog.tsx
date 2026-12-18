import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { DropdownMenu, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Selector } from "@astryxdesign/core/Selector";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { useToast } from "@astryxdesign/core/Toast";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Building2, Ellipsis } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { AccountDetail } from "./account-directory";
import { environmentApi } from "./admin-api";
import { adminListTable } from "./admin-list-table";
import { ListError } from "./list-controls";
import { ListTimestamp } from "./list-timestamp";
import { MembershipDialog, roleName, type MemberAction } from "./organization-roles";
import { fetchOrganizationOptions, organizationOptionsKey, organizationsKey } from "./organization-options";
import { DialogActions, DotStatus, ResourceDialog, ResourceEmpty, ResourceSection } from "./resource-ui";

type Action = { type: "add" } | { type: MemberAction; id: string };
export function AccountOrganizations({ account, label, canManage }: {
  account: AccountDetail; label: string; canManage: boolean;
}) {
  const [action, setAction] = useState<Action>();
  const toast = useToast();
  const query = useQueryClient();
  const close = () => setAction(undefined);
  const selected = action && action.type !== "add" ? account.organizations.find(org => org.id === action.id) : undefined;
  function saved() {
    close();
    toast({ body: "所属組織を更新しました。" });
    for (const queryKey of [["admin-accounts"], organizationsKey, ["admin-audit"], ["scoped-keys"]]) void query.invalidateQueries({ queryKey });
  }
  return <ResourceSection title="所属組織" action={canManage && !account.disabledAt &&
    <Button size="sm" variant="secondary" label="組織に追加" onClick={() => setAction({ type: "add" })} />}>
    <Card padding={0} className="resource-table membership-table">
      {!account.organizations.length ? <ResourceEmpty icon={Building2} title="所属組織はありません。" /> :
        <Table className={adminListTable} aria-label="所属組織">
          <TableHeader><TableRow>
            <TableHeaderCell className="w-[35%]">組織</TableHeaderCell>
            <TableHeaderCell className="w-[17%]">ロール</TableHeaderCell>
            <TableHeaderCell>グループ</TableHeaderCell>
            <TableHeaderCell className="w-36">加入日</TableHeaderCell>
            {canManage && <TableHeaderCell className="w-14"><span className="sr-only">操作</span></TableHeaderCell>}
          </TableRow></TableHeader>
          <TableBody>{account.organizations.map(org => <TableRow key={org.id}>
            <TableCell>
              <Link className="wrap-anywhere text-(--resource-accent) hover:underline" to="/"
                search={{ section: "organizations", organization: org.id, tab: "people" }}>{org.name}</Link>
              {org.active === false && <span className="ml-2"><DotStatus active={false} /></span>}
            </TableCell>
            <TableCell className="wrap-anywhere">{roleName(org)}</TableCell>
            <TableCell className="wrap-anywhere">{org.groups?.join("、") || "—"}</TableCell>
            <TableCell>{org.joinedAt ? <ListTimestamp value={org.joinedAt} format="date" /> : "—"}</TableCell>
            {canManage && <TableCell><DropdownMenu presentation="popover" alignment="end"
              renderTrigger={props => <IconButton {...props} type="button" label={org.name + "の操作"} variant="ghost" size="sm" icon={<Ellipsis size={16} />} />}>
              <DropdownMenuItem label="ロールを編集" onClick={() => setAction({ type: "role", id: org.id })} />
              <DropdownMenuItem label={org.active === false ? "メンバーを有効化" : "メンバーを無効化"}
                onClick={() => setAction({ type: org.active === false ? "enable" : "disable", id: org.id })} />
              <DropdownMenuItem variant="destructive" label="組織から削除" onClick={() => setAction({ type: "remove", id: org.id })} />
            </DropdownMenu></TableCell>}
          </TableRow>)}</TableBody>
        </Table>}
    </Card>
    {canManage && action && (action.type === "add"
      ? !account.disabledAt && <AddOrganization account={account} label={label} onClose={close} onSave={saved} />
      : selected && <MembershipDialog org={selected} action={action.type} subject={account.id} label={label} onSave={saved} onClose={close} />)}
  </ResourceSection>;
}

function AddOrganization({ account, label, onClose, onSave }: {
  account: AccountDetail; label: string; onClose: () => void; onSave: () => void;
}) {
  const [selected, setSelected] = useState("");
  const options = useQuery({ queryKey: organizationOptionsKey, queryFn: fetchOrganizationOptions, retry: false });
  const save = useMutation({
    mutationFn: () => environmentApi(`/organizations/${selected}/membership`, "POST", { subject: account.id, member: true }),
    onSuccess: onSave,
  });
  const available = (options.data ?? []).filter(org => !account.organizations.some(member => member.id === org.id));
  const selector = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Do not steal focus from a user who has already moved to a different control.
    if (!options.isPending && document.activeElement?.matches(".resource-dialog h2")) selector.current?.focus();
  }, [options.isPending]);
  const valid = options.isSuccess && available.some(org => org.id === selected);
  function close() { if (!save.isPending) onClose(); }
  return <ResourceDialog open firstField={selector} title="組織に追加" description={label} width={540} onClose={close} showClose={!save.isPending}>
    <form onSubmit={event => { event.preventDefault(); if (valid && !save.isPending) save.mutate(); }}>
      {options.isError ? <ListError query={options} title="組織の一覧を読み込めませんでした。" />
        : options.isPending ? <Skeleton width="100%" height={48} /> : !available.length ? <p>追加できる組織はありません。</p> :
          <Selector ref={selector} hasSearch searchPlaceholder="組織を検索" emptySearchText="一致する組織はありません。" label="組織" value={selected}
            options={[{ value: "", label: "組織を選択" }, ...available.map(({ id, name }) => ({ value: id, label: name }))]}
            onChange={setSelected} isDisabled={save.isPending} />}
      {save.error && <Banner status="error" role="alert" title={save.error.message} />}
      <DialogActions submit="追加する" pending={save.isPending} disabled={!valid} onClose={close} />
    </form>
  </ResourceDialog>;
}
