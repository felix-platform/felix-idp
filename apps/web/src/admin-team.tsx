import { useToast } from "@astryxdesign/core/Toast";
import { Card } from "@astryxdesign/core/Card";
import { Code } from "@astryxdesign/core/Code";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Heading } from "@astryxdesign/core/Heading";
import { IconButton } from "@astryxdesign/core/IconButton";
import { AccountAvatar } from "./account-avatar";
import { StatusBadge } from "./status-badge";
import { LoadingRows } from "./loading";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { ActionDialog } from "./action-dialog";
import { FormTextInput } from "./form-text-input";
import { DropdownMenu, DropdownMenuItem } from "@astryxdesign/core/DropdownMenu";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { CircleDashed, CircleUserRound, Copy, Ellipsis, Plus } from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import { AdminError, api } from "./admin-api";
import { ListFilter } from "./list-filter";
import { workspaceKey } from "./workspace-create";
import "./team-members.css";

export const teamMembersKey = ["admin-team-members"];
export const teamRoleLabels = { admin: "管理者", viewer: "閲覧者" };
const roleLabels = { "": "すべての権限", ...teamRoleLabels };
const statusLabels = { "": "すべての状態", active: "有効", disabled: "無効" };
const dateFormat = new Intl.DateTimeFormat("ja-JP", { year: "numeric", month: "short", day: "numeric" });

type Member = { mfa: boolean; lockedUntil: string | null; id: string; email: string; displayName: string | null; avatarUrl: string | null; disabledAt: string | null; role: "admin" | "viewer"; lastActiveAt: string | null };
export type TeamIdentity = Pick<Member, "id" | "email" | "displayName" | "avatarUrl" | "role">;
export type MembersPage = { members: Member[]; hasMore: boolean };
type Action = { type: "invite" } | { type: "role" | "reset-mfa" | "revoke-access"; member: Member };
type Delivery = { invitationDelivery?: "sent" | "failed" };
const actions = {
  invite: { title: "メンバーを招待", submit: "招待メールを送る", success: "メンバーを追加し、招待メールを送信しました。" },
  role: { title: "権限を変更", submit: "変更する", success: "権限を更新しました。" },
  "reset-mfa": { title: "多要素認証をリセット", submit: "リセットする", success: "多要素認証をリセットしました。" },
  "revoke-access": { title: "アクセス権を剥奪", submit: "アクセス権を剥奪", success: "アクセス権を剥奪しました。" },
};


function InvitationWarning() {
  const [copyStatus, setCopyStatus] = useState("");
  const url = new URL("/", window.location.origin).href;
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopyStatus("コピーしました。");
    } catch {
      setCopyStatus("表示されたURLを選択してコピーしてください。");
    }
  }
  return <Banner
    status="warning"
    role="alert"
    className="mb-4"
    title="メンバーを追加しました。招待メールの送信を確認できなかったため、本人にログインURLを共有してください。"
  >
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Code className="min-w-0 select-all break-all text-xs">{url}</Code>
      <Button
        size="sm"
        variant="secondary"
        type="button"
        onClick={() => void copy()}
        icon={<Copy size={14} aria-hidden="true" />}
        label="URLをコピー"
      />
      <span role="status">{copyStatus}</span>
    </div>
  </Banner>;
}

const roleOptions = (["viewer", "admin"] as const).map(value => ({ value, label: roleLabels[value] }));

export function TeamMembers({ viewerId, canManage }: { viewerId: string; canManage: boolean }) {
  const [selectedRole, setSelectedRole] = useState("viewer");
  const [confirmationEmail, setConfirmationEmail] = useState("");
  const query = useQueryClient();
  const invite = useSearch({ from: "/", select: search => search.invite });
  const navigate = useNavigate({ from: "/" });
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("");
  const [status, setStatus] = useState("");
  const [memberAction, setAction] = useState<Action | null>(null);
  const action: Action | null = invite && canManage ? { type: "invite" } : memberAction;
  const toast = useToast();
  const [deliveryFailed, setDeliveryFailed] = useState(false);
  const inviteTrigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLButtonElement | null>(null);
  const inviteEmail = useRef<HTMLInputElement>(null);
  const term = search.trim();
  const filtered = Boolean(term || role || status);
  const members = useQuery({
    queryKey: [...teamMembersKey, page, term, role, status],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page) });
      if (term) params.set("q", term);
      if (role) params.set("role", role);
      if (status) params.set("status", status);
      return api<MembersPage>(`/team/members?${params}`);
    },
    retry: false,
  });
  const change = useMutation({
    mutationFn: ({ action, email, displayName, inviteRole }: { action: Action; inviteRole: string; email: string; displayName: string }) => {
      if (action.type === "invite") {
        return api<Delivery>("/team/members", "POST", { email, displayName: displayName || null, role: inviteRole, sendInvitation: true });
      }
      return api<Delivery>("/security/" + action.type, "POST", {
        id: action.member.id,
        ...(action.type === "role" && { role: selectedRole }),
        ...(action.type === "revoke-access" && { email: confirmationEmail }),
      });
    },
    gcTime: 0,
    onSuccess: (result, { action }) => {
      const failed = action.type === "invite" && result.invitationDelivery !== "sent";
      setDeliveryFailed(failed);
      if (!failed) toast({ body: actions[action.type].success });
      closeAction();
      setPage(1);
      void query.invalidateQueries({ queryKey: teamMembersKey });
      void query.invalidateQueries({ queryKey: workspaceKey });
      void query.invalidateQueries({ queryKey: ["admin-login-methods"] });
      void query.invalidateQueries({ queryKey: ["admin-audit"] });
    },
    onError: error => {
      if (error instanceof AdminError && error.status === 401) {
        void query.invalidateQueries({ queryKey: ["admin-session"] });
      } else {
        void query.invalidateQueries({ queryKey: teamMembersKey });
      }
    },
  });

  function closeAction() {
    setSelectedRole("viewer");
    setConfirmationEmail("");
    setAction(null);
    if (invite) {
      void navigate({ search: previous => ({ ...previous, invite: undefined }), replace: true });
    }
  }

  function openAction(target: Action, trigger: HTMLButtonElement | null) {
    returnFocus.current = trigger;
    change.reset();
    setDeliveryFailed(false);
    setSelectedRole(target.type === "invite" ? "viewer" : target.member.role);
    setConfirmationEmail("");
    setAction(target);
  }
  function resetFilters() {
    setPage(1);
    setSearch("");
    setRole("");
    setStatus("");
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!action || change.isPending) return;
    if (action.type === "revoke-access" && confirmationEmail !== action.member.email) return;
    if (action.type === "role" && selectedRole === action.member.role) return;
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const displayName = String(data.get("displayName") ?? "").trim();
    change.mutate({ action, email, displayName, inviteRole: selectedRole });
  }
  const text = actions[action?.type ?? "invite"];
  const description = (() => {
    if (!action || action.type === "invite") return "このアドレスに選択した権限を付与し、ログインURLをメールで送ります。";
    const { email } = action.member;
    if (action.type === "role") return <span className="[overflow-wrap:anywhere]">{email}</span>;
    if (action.type === "reset-mfa") return `${email} の認証アプリ、パスキー、復旧コードを削除し、管理画面の全セッションを終了します。`;
    return `${email} をチームから削除します。アクセスは直ちに停止され、復帰には再招待が必要です。確認のためメールアドレスを入力してください。`;
  })();
  return (
    <section aria-labelledby="team-members-title" className="members-page">
      <header className="members-heading">
        <Heading level={1} id="team-members-title">メンバー</Heading>
        <p>ダッシュボードを使用するチームメンバーを招待し、アクセスを管理します。</p>
      </header>
      {deliveryFailed && <InvitationWarning />}
      <div className="members-toolbar">
        <FormTextInput
          label="名前またはメールアドレスで検索"
          isLabelHidden
          type="search"
          startIcon="search"
          placeholder="名前またはメールアドレスで検索"
          maxLength={254}
          value={search}
          containerClassName="w-full min-w-0 sm:max-w-xs"
          onChange={(value) => {
            setPage(1);
            setSearch(value);
          }}
        />
        <div className="members-filters">
          <ListFilter className="members-filter" label="権限" icon={CircleUserRound} options={roleLabels} value={role}
            onChange={value => { setPage(1); setRole(value); }} />
          <ListFilter className="members-filter" label="状態" icon={CircleDashed} options={statusLabels} value={status}
            onChange={value => { setPage(1); setStatus(value); }} />
        </div>
        {canManage && <Button
          ref={inviteTrigger}
          type="button"
          size="sm"
          className="console-primary members-invite"
          onClick={(event) => openAction({ type: "invite" }, event.currentTarget)}
          variant="primary"
          icon={<Plus size={16} aria-hidden="true" />}
          label="メンバーを招待"
        />}
      </div>
      {members.isError ? <div className="space-y-2">
        <Banner status="error" role="alert" title={members.error.message} />
        <Button variant="secondary" size="sm" onClick={() => void members.refetch()} label="再読み込み" />
      </div> : <Card padding={0} className="members-table-wrap"><Table aria-label="メンバー一覧" className="members-table">
        <TableHeader>
          <TableRow>
            <TableHeaderCell scope="col">メンバー</TableHeaderCell>
            <TableHeaderCell scope="col">
              <abbr title="多要素認証">MFA</abbr>
            </TableHeaderCell>
            <TableHeaderCell scope="col">権限</TableHeaderCell>
            <TableHeaderCell scope="col">最終アクティブ</TableHeaderCell>
            <TableHeaderCell scope="col" aria-label="操作" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.isPending && (
            <TableRow>
              <TableCell colSpan={5}>
                <LoadingRows />
              </TableCell>
            </TableRow>
          )}
          {members.isSuccess && !members.data.members.length && (
            <TableRow>
              <TableCell colSpan={5}>
                <EmptyState isCompact role="status"
                  title={filtered ? "条件に一致するメンバーはいません。" : "メンバーはいません。"}
                  actions={filtered && <Button size="sm" variant="secondary" onClick={resetFilters} label="絞り込みを解除" />} />
              </TableCell>
            </TableRow>
          )}
          {members.data?.members.map((member) => {
            const self = viewerId === `member:${member.id}`;
            return (
              <TableRow key={member.id}>
                <TableCell>
                  <div className="members-identity">
                    <AccountAvatar label={member.displayName || member.email} avatarUrl={member.avatarUrl} size={24} />
                    <div className="members-identity-text">
                      <div className="members-name">
                        <span>{member.displayName || member.email}</span>
                        {self && <span className="members-tag">あなた</span>}
                        {member.lockedUntil && Date.parse(member.lockedUntil) > Date.now() && <span>パスワードロック中（{new Date(member.lockedUntil).toLocaleTimeString("ja-JP")}まで）</span>}
                        {member.disabledAt && <StatusBadge label="無効" />}
                      </div>
                      {member.displayName && <span className="members-email">{member.email}</span>}
                    </div>
                  </div>
                </TableCell>
                <TableCell>
                  <StatusBadge label={member.mfa ? "有効" : "未設定"} />
                </TableCell>
                <TableCell>
                  {roleLabels[member.role]}
                </TableCell>
                <TableCell>
                  {member.lastActiveAt ? (
                    <time dateTime={member.lastActiveAt}>{dateFormat.format(new Date(member.lastActiveAt))}</time>
                  ) : (
                    <span className="text-(--color-text-secondary)">記録なし</span>
                  )}
                </TableCell>
                <TableCell className="text-right">
                  {canManage && !self && <MemberActions member={member} onAction={openAction} />}
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table></Card>}
      {(page > 1 || members.data?.hasMore) && <nav aria-label="メンバーのページ切り替え" className="mt-4 flex items-center justify-end gap-3 text-sm">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          isDisabled={page === 1}
          onClick={() => setPage(page - 1)}
          label="前へ"
        />
        <span>{page} ページ</span>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          isDisabled={!members.data?.hasMore}
          onClick={() => setPage(page + 1)}
          label="次へ"
        />
      </nav>}
      <ActionDialog
        open={Boolean(action)}
        title={text.title}
        width={action?.type === "role" ? 480 : 420}
        onClose={() => {
          if (!change.isPending) closeAction();
        }}
        showClose={!change.isPending}
        firstField={action?.type === "invite" ? inviteEmail : undefined}
        returnTo={() => (returnFocus.current?.isConnected ? returnFocus.current : (inviteTrigger.current ?? false))}
        description={description}
      >
        <form onSubmit={submit} className="grid min-w-0 gap-5" aria-busy={change.isPending}>
          {action?.type === "invite" && (
            <div className="grid gap-4">
              <FormTextInput
                label="メールアドレス"
                ref={inviteEmail}
                type="email"
                htmlName="email"
                autoComplete="off"
                required
                maxLength={254}
                isDisabled={change.isPending}
                containerClassName="w-full"
              />
              <FormTextInput
                label="表示名（任意）"
                htmlName="displayName"
                autoComplete="off"
                maxLength={100}
                isDisabled={change.isPending}
              />
            </div>
          )}
          {(action?.type === "role" || action?.type === "invite") && (
            <RadioList label="権限" size="sm" isLabelHidden={action.type === "role"}
              value={selectedRole} onChange={setSelectedRole} isDisabled={change.isPending}>
              {roleOptions.map(option => <RadioListItem key={option.value} {...option} />)}
            </RadioList>
          )}
          {action?.type === "role" && (
            <p className="text-sm text-(--color-text-secondary) [text-wrap:pretty]">
              変更すると、このメンバーは管理画面からログアウトします。
            </p>
          )}
          {action?.type === "revoke-access" && (
            <FormTextInput label="確認用メールアドレス" type="email" autoComplete="off" required
              value={confirmationEmail} onChange={setConfirmationEmail}
              isDisabled={change.isPending} containerClassName="w-full" />
          )}
          {change.error && <Banner status="error" role="alert" title={change.error.message} />}
          <div className="idp-dialog-actions">
            <Button
              type="button"
              variant="secondary"
              isDisabled={change.isPending}
              onClick={closeAction}
              label="キャンセル"
            />
            <Button
              type="submit"
              isDisabled={change.isPending || (action?.type === "role" && selectedRole === action.member.role)
                || (action?.type === "revoke-access" && confirmationEmail !== action.member.email)}
              variant="primary"
              label={change.isPending ? "処理中…" : text.submit}
            />
          </div>
        </form>
      </ActionDialog>
    </section>
  );
}

function MemberActions({ member, onAction }: {
  member: Member; onAction: (action: Action, trigger: HTMLButtonElement | null) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  return <DropdownMenu
    presentation="popover"
    placement="below"
    alignment="end"
    renderTrigger={(props) => (
      <IconButton variant="ghost" size="sm"
        type="button"
        {...props}
        label={`${member.email} の操作`}
        className="ml-auto"
        ref={(node) => {
          props.ref(node);
          trigger.current = node;
        }}
       icon={<Ellipsis size={17} aria-hidden="true" />} />
    )}
  >
    {!member.disabledAt && <DropdownMenuItem label={actions.role.title}
      onClick={() => onAction({ type: "role", member }, trigger.current)} />}
    {!member.disabledAt && member.mfa && <DropdownMenuItem label={actions["reset-mfa"].title}
      onClick={() => onAction({ type: "reset-mfa", member }, trigger.current)} />}
    <DropdownMenuItem label={actions["revoke-access"].title}
      onClick={() => onAction({ type: "revoke-access", member }, trigger.current)} />
  </DropdownMenu>;
}
