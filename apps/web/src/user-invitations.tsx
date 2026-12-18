import { useSearch } from "@tanstack/react-router";
import { ListError, ListPagination } from "./list-controls";
import { ListTimestamp } from "./list-timestamp";
import { useToast } from "@astryxdesign/core/Toast";
import { Card } from "@astryxdesign/core/Card";
import { Banner } from "@astryxdesign/core/Banner";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { LoadingRows } from "./loading";
import { Button } from "@astryxdesign/core/Button";
import { Selector } from "@astryxdesign/core/Selector";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Plus, UserRound } from "lucide-react";
import { useListPosition } from "./list-position";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { DialogActions, ResourceDialog, ResourceEmpty } from "./resource-ui";
import { adminListTable } from "./admin-list-table";
import { AdminError, environmentApi } from "./admin-api";
import { FormTextInput } from "./form-text-input";
import { ListFilter, useUpdateFilters } from "./list-filter";
import { roleLabels } from "./organization-roles";
import { useInvitationUpdates } from "./invitation-updates";
import { useOrganization, fetchOrganizationOptions, organizationOptionsKey, organizationsKey, type OrganizationRef } from "./organization-options";

const invitationKey = ["admin-user-invitations"];
const states = {
  pending: "承諾待ち", accepted: "承諾済み", expired: "期限切れ", revoked: "取り消し済み",
};
const statusOptions = { "": "すべての状態", ...states };


type Invitation = {
  id: string; email: string; role: string; organization: OrganizationRef | null; state: keyof typeof states;
  createdAt: string; expiresAt: string; lastSentAt: string | null;
};
type InvitationPage = { invitations: Invitation[]; hasMore: boolean };
type InviteAction = { type: "create" } | { type: "resend" | "revoke"; invitation: Invitation };

export function useInvitationFilters() {
  const { section, tab, organization, invitation: status = "" } = useSearch({ from: "/" });
  const update = useUpdateFilters();
  const filterOrg = organization && organization !== "none" ? organization : "";
  const position = useListPosition(section === "organizations" ? "invitations:" + organization : "invitations",
    [status, filterOrg], tab === "invitations");
  return { ...position, status, filterOrg, update };
}

export function UserInvitations({ renderHeader, canManage, filters, org }: {
  org?: OrganizationRef;
  renderHeader?: (action: ReactNode) => ReactNode;
  canManage: boolean;
  filters: ReturnType<typeof useInvitationFilters>;
}) {
  const { text, setText, term, status, filterOrg, update, page, setPage } = filters;
  const scoped = Boolean(org);
  const query = useQueryClient();
  const trigger = useRef<HTMLElement | null>(null);
  const [formOrg, setFormOrg] = useState("");
  const [action, setAction] = useState<InviteAction | null>(null);
  const toast = useToast();
  const organizationId = org?.id ?? formOrg;
  const [role, setRole] = useState("member");
  const details = useOrganization(action?.type === "create" ? organizationId : undefined);
  const roles = [
    ...Object.entries(roleLabels).map(([value, label]) => ({ value, label })),
    ...(details.data?.customRoles ?? []).map(({ slug, name }) => ({ value: slug, label: name })),
  ];
  const invalid = action?.type === "create" && !!organizationId
    && (!details.isSuccess || !details.data || !roles.some(option => option.value === role));
  const orgs = useQuery({ queryKey: organizationOptionsKey, queryFn: fetchOrganizationOptions, enabled: !scoped, retry: false });
  const orgOptions = (orgs.data ?? []).map(({ id, name }) => ({ value: id, label: name }));
  const list = useQuery({
    queryKey: [...invitationKey, "list", term, status, filterOrg, page],
    queryFn: () => environmentApi<InvitationPage>(`/invitations?${new URLSearchParams({ page: String(page), q: term, status, organizationId: filterOrg })}`),
    retry: false,
  });
  function refreshInvitations() {
    for (const queryKey of [invitationKey, organizationsKey, ["admin-accounts"]]) void query.invalidateQueries({ queryKey });
  }
  const notify = useInvitationUpdates(refreshInvitations);
  const save = useMutation({
    gcTime: 0,
    mutationFn: ({ target, email }: { target: InviteAction; email: string }) => target.type === "create"
      ? environmentApi<{ delivery?: "sent" | "failed" }>("/invitations", "POST", { email, organizationId: organizationId || null, role: organizationId ? role : undefined })
      : environmentApi<{ delivery?: "sent" | "failed" }>(`/invitations/${encodeURIComponent(target.invitation.id)}/${target.type}`, "POST"),
    async onSuccess(result, { target }) {
      notify();
      void query.invalidateQueries({ queryKey: ["user-emails"] });
      await query.invalidateQueries({ queryKey: [...invitationKey, "list"] });
      toast({ type: result.delivery === "failed" ? "error" : "info", body: result.delivery === "failed" ? "招待を保存しました。メール送信に失敗したため、時間をおいて再送してください。"
        : target.type === "revoke" ? "招待を取り消しました。" : "招待メールを送信しました。" });
      setAction(null);
    },
    onError(error, { target }) {
      if (target.type === "create" || !(error instanceof AdminError) || error.code !== "invitation_not_pending") return;
      setAction(null);
      toast({ type: "error", body: error.message });
      refreshInvitations();
    },
  });
  // Returning from another tab can refresh the list while a confirmation is open.
  useEffect(() => {
    if (!action || action.type === "create" || save.isPending || !list.isSuccess) return;
    if (list.data.invitations.some(invite => invite.id === action.invitation.id && invite.state === "pending")) return;
    setAction(null);
    toast({ type: "info", body: "招待の状態が変わりました。一覧でご確認ください。" });
  }, [action, save.isPending, list.isSuccess, list.data, toast]);
  function open(next: InviteAction) {
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setFormOrg(filterOrg);
    setRole("member");
    save.reset();
    setAction(next);
  }
  function close() { if (!save.isPending) setAction(null); }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action && !invalid && !save.isPending) save.mutate({ target: action, email: String(new FormData(event.currentTarget).get("email") ?? "") });
  }
  const title = action?.type === "revoke" ? "招待を取り消す" : action?.type === "resend" ? "招待メールを再送" : "ユーザーを招待";
  const filtering = Boolean(term || status || (!scoped && filterOrg));
  return <>
    {!scoped && renderHeader?.(
      <Button size="sm" className="resource-primary" variant="primary" label="ユーザーを招待" aria-haspopup="dialog" onClick={() => open({ type: "create" })} />
    )}
    <section className="space-y-4" aria-label="ユーザーの招待">
      <div className="resource-toolbar">
        <FormTextInput label="招待を検索" isLabelHidden type="search" startIcon="search"
          value={text} onChange={setText} placeholder="メールアドレスで検索" maxLength={254}
          containerClassName={scoped ? "min-w-0 flex-1 basis-52" : "w-full sm:max-w-xs"} />
        <ListFilter label="状態" icon={Plus} value={status} options={statusOptions}
          onChange={value => { update({ invitation: value || undefined }); setPage(1); }} />
        {!scoped && (orgs.isPending ? <Skeleton width={84} height={32} /> : <ListFilter label="組織" icon={Building2} searchLabel="組織を検索" value={filterOrg}
          options={{ "": "すべての組織", ...(filterOrg ? { [filterOrg]: "選択した組織" } : {}), ...Object.fromEntries(orgOptions.map(({ value, label }) => [value, label])) }}
          onChange={value => { update({ organization: value || undefined }); setPage(1); }} />)}
        {(text || status || (!scoped && filterOrg)) && <Button variant="ghost" size="sm" label="クリア" onClick={() => {
          setText(""); update({ invitation: undefined, organization: org?.id }); setPage(1);
        }} />}
        {scoped && canManage && <Button size="sm" className="resource-primary ml-auto" variant="primary" label="ユーザーを招待"
          aria-haspopup="dialog" onClick={() => open({ type: "create" })} />}
      </div>
      {orgs.isError && <ListError query={orgs} title="組織の一覧を読み込めませんでした。" />}
      <Card padding={0} className="resource-table invitation-table">
        {list.isPending && <LoadingRows />}
        {list.error && <ListError query={list} title="招待一覧を読み込めませんでした。" />}
        {list.data && !list.isError && (list.data.invitations.length ? <Table className={adminListTable} aria-label="招待一覧">
          <TableHeader><TableRow>
            <TableHeaderCell>メールアドレス</TableHeaderCell>{!scoped && <TableHeaderCell>組織</TableHeaderCell>}
            <TableHeaderCell>ロール</TableHeaderCell><TableHeaderCell>状態</TableHeaderCell><TableHeaderCell>有効期限</TableHeaderCell>{canManage && <TableHeaderCell>操作</TableHeaderCell>}
          </TableRow></TableHeader>
          <TableBody>{list.data.invitations.map(invite => <TableRow key={invite.id}>
            <TableCell><span className="break-all">{invite.email}</span></TableCell>
            {!scoped && <TableCell className="wrap-anywhere">{invite.organization?.name ?? "—"}</TableCell>}
            <TableCell className="wrap-anywhere">{invite.organization
              ? invite.role === "member" || invite.role === "admin" ? roleLabels[invite.role] : invite.role
              : "—"}</TableCell>
            <TableCell>{states[invite.state]}{invite.state === "pending" && !invite.lastSentAt && "（未送信）"}</TableCell>
            <TableCell><ListTimestamp value={invite.expiresAt} /></TableCell>
            {canManage && <TableCell>{invite.state === "pending" && <div className="flex flex-wrap gap-2">
              <Button variant="ghost" size="sm" label="再送" aria-label={`${invite.email}への招待を再送`}
                onClick={() => open({ type: "resend", invitation: invite })} />
              <Button variant="ghost" size="sm" label="取り消す" aria-label={`${invite.email}への招待を取り消す`}
                onClick={() => open({ type: "revoke", invitation: invite })} />
            </div>}</TableCell>}
          </TableRow>)}</TableBody>
        </Table> : <ResourceEmpty icon={UserRound}
          title={filtering ? "条件に一致する招待はありません。" : scoped ? "この組織に招待はありません。" : "この環境に招待はありません。"}
          action={!scoped && !filtering && canManage && <Button size="sm" variant="secondary" label="ユーザーを招待"
            aria-haspopup="dialog" onClick={() => open({ type: "create" })} />} />)}
      </Card>
      <ListPagination page={page} hasMore={list.data?.hasMore} onPageChange={setPage} />
      {action && <ResourceDialog open title={title} width={540}
        description={action?.type === "create" ? (org ? `「${org.name}」への招待リンクをメールで送ります。` : "招待先へ承諾リンクをメールで送ります。") : <span className="wrap-anywhere">{action?.invitation.email}</span>}
        onClose={close} showClose={!save.isPending} returnTo={trigger}>
        <form onSubmit={submit}>
          <div className="space-y-4">
            {action.type === "create" && <>
              <FormTextInput label="メールアドレス" htmlName="email" type="email" required maxLength={254} hasAutoFocus />
              {org && <FormTextInput label="組織" value={org.name} isReadOnly />}
              {!scoped && (orgs.isError ? <ListError query={orgs} title="組織の一覧を読み込めませんでした。" /> : orgs.isPending ? <Skeleton width="100%" height={48} /> : <Selector label="組織（任意）" hasSearch searchPlaceholder="組織を検索" emptySearchText="一致する組織はありません。" value={formOrg} options={[{ value: "", label: "組織なし" }, ...orgOptions]}
                onChange={value => { setFormOrg(value); setRole("member"); }} placement="below" isDisabled={orgs.isError || save.isPending} />)}
              {organizationId && (details.isError ? <ListError query={details} title="ロールを読み込めませんでした。" />
                : details.isPending ? <Skeleton width="100%" height={48} />
                : !details.data ? <Banner status="error" title="組織が見つかりません。" /> :
                  <Selector label="ロール" value={role} options={roles} hasSearch={roles.length > 6} searchPlaceholder="ロールを検索"
                    onChange={setRole} isDisabled={save.isPending} />)}
            </>}
            {save.error && <Banner status="error" role="alert" title={save.error.message} />}
          </div>
          <DialogActions submit={title} disabled={invalid} onClose={close} danger={action.type === "revoke"} pending={save.isPending} />
        </form>
      </ResourceDialog>}
    </section>
  </>;
}
