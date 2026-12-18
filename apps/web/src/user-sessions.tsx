import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { IconButton } from "@astryxdesign/core/IconButton";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { Link } from "@tanstack/react-router";
import { Monitor, ChevronRight, Download } from "lucide-react";
import { useState } from "react";
import type { UserSession } from "./account-directory";
import { adminListTable } from "./admin-list-table";
import { useApplications } from "./applications";
import { downloadCsv } from "./download-csv";
import { ListPagination } from "./list-controls";
import { ListTimestamp } from "./list-timestamp";
import { CopyValue, DotStatus, Fields, ResourceDialog, ResourceEmpty } from "./resource-ui";

const methodNames: Record<string, string> = {
  password: "パスワード", email: "確認コード", mfa: "多要素認証", saml: "SSO", microsoft: "Microsoft", google: "Google",
};
function methods(session: UserSession) {
  return session.methods.map(method => methodNames[method] ?? method).join("、") || "記録なし";
}

function sessionStatus(session: UserSession) {
  const expired = Date.parse(session.expiresAt) <= Date.now();
  return { active: session.active && !expired, label: expired ? "期限切れ" : session.active ? "有効" : "終了済み" };
}

function SessionStatus({ session }: { session: UserSession }) {
  return <DotStatus {...sessionStatus(session)} />;
}

export function UserSessions({ sessions, revoke, page, hasMore, onPageChange }: {
  sessions: UserSession[]; revoke?: () => void; page: number; hasMore: boolean; onPageChange: (page: number) => void;
}) {
  const [selected, setSelected] = useState<UserSession>();
  const clients = useApplications(sessions.some(session => session.clients.length > 0));
  const names = new Map(clients.data?.map(client => [client.id, client.name]));
  const appNames = (session: UserSession) => session.clients.map(id => names.get(id) ?? id).join("、");
  function download() {
    downloadCsv("sessions.csv", [["状態", "開始日時", "有効期限", "組織", "認証方式", "アプリケーション", "クライアントID"],
      ...sessions.map(session => [sessionStatus(session).label, session.createdAt ?? "", session.expiresAt,
        session.organizationName ?? "", methods(session), appNames(session), session.clients.join(", ")])]);
  }
  if (page === 1 && !sessions.length) return <Card padding={0} className="resource-table"><ResourceEmpty icon={Monitor} title="セッションはありません。" /></Card>;
  return <>
    <div className="resource-toolbar">
      <p className="text-sm text-(--color-text-secondary)">有効なセッションと、期限から30日以内の履歴を表示します。</p>
      {revoke && sessions.some(session => session.active && Date.parse(session.expiresAt) > Date.now()) && <Button size="sm" variant="secondary" label="有効なセッションを終了" onClick={revoke} />}
      <IconButton className="resource-export" variant="ghost" size="sm" label="このページのセッションをエクスポート"
        icon={<Download size={16} />} onClick={download} />
    </div>
    <Card padding={0} className="resource-table session-table">
      <Table aria-label="セッション" className={adminListTable}>
        <TableHeader><TableRow>
          <TableHeaderCell scope="col" className="w-24">状態</TableHeaderCell>
          <TableHeaderCell scope="col" className="w-36">開始日時</TableHeaderCell>
          <TableHeaderCell scope="col" className="w-36">有効期限</TableHeaderCell>
          <TableHeaderCell scope="col">組織</TableHeaderCell>
          <TableHeaderCell scope="col" className="w-36">認証方式</TableHeaderCell>
          {sessions.some(item => "ipAddress" in item) && <TableHeaderCell scope="col" className="w-40">IPアドレス</TableHeaderCell>}
          <TableHeaderCell scope="col">アプリケーション</TableHeaderCell>
          <TableHeaderCell scope="col" className="w-10"><span className="sr-only">詳細</span></TableHeaderCell>
        </TableRow></TableHeader>
        <TableBody>{sessions.map((session, index) => <TableRow key={session.expiresAt + index}>
          <TableCell><Button size="sm" variant="ghost" className="resource-row-link px-0!" aria-haspopup="dialog"
            label={"セッション " + (index + 1) + " の詳細"} aria-label={"セッション " + (index + 1) + " の詳細"}
            onClick={() => setSelected(session)}><SessionStatus session={session} /></Button></TableCell>
          <TableCell>{session.createdAt ? <ListTimestamp value={session.createdAt} /> : "—"}</TableCell>
          <TableCell><ListTimestamp value={session.expiresAt} /></TableCell>
          <TableCell className="wrap-anywhere">{session.organizationName ?? "—"}</TableCell>
          <TableCell className="wrap-anywhere">{methods(session)}</TableCell>
          {"ipAddress" in session && <TableCell className="wrap-anywhere">{session.ipAddress ?? "—"}</TableCell>}
          <TableCell><div className="truncate" title={appNames(session)}>{appNames(session) || "—"}</div></TableCell>
          <TableCell><ChevronRight size={16} className="resource-chevron" aria-hidden="true" /></TableCell>
        </TableRow>)}</TableBody>
      </Table>
    </Card>
    <ListPagination page={page} hasMore={hasMore} onPageChange={onPageChange} />
    {selected && <ResourceDialog open title="ユーザーのセッション" width={600} onClose={() => setSelected(undefined)}>
      <Fields values={{
        状態: <SessionStatus session={selected} />,
        開始日時: selected.createdAt && <ListTimestamp value={selected.createdAt} format="inline" />,
        有効期限: <ListTimestamp value={selected.expiresAt} format="inline" />,
        ...("ipAddress" in selected && {
          IPアドレス: selected.ipAddress || "記録なし",
          ユーザーエージェント: selected.userAgent || "記録なし",
        }),
        組織: selected.organizationId && selected.organizationName
          ? <Link to="/" search={{ section: "organizations", organization: selected.organizationId }} className="underline">{selected.organizationName}</Link>
          : selected.organizationId ?? "記録なし",
        認証方式: methods(selected),
        アプリケーション: !!selected.clients.length && <div className="grid gap-3">{selected.clients.map(id =>
          <div key={id} className="grid min-w-0 justify-items-start gap-1">
            {names.has(id) && <Link to="/" search={{ section: "applications", client: id }} className="underline">{names.get(id)}</Link>}
            <CopyValue label="クライアントID" value={id} />
          </div>)}</div>,
      }} />
      <div className="idp-dialog-actions"><Button size="sm" variant="secondary" label="完了" onClick={() => setSelected(undefined)} /></div>
    </ResourceDialog>}
  </>;
}
