import { Card } from "@astryxdesign/core/Card";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { useQuery } from "@tanstack/react-query";
import { Mail } from "lucide-react";
import { useState } from "react";
import { environmentApi } from "./admin-api";
import { adminListTable } from "./admin-list-table";
import { ListError, ListPagination } from "./list-controls";
import { ListTimestamp } from "./list-timestamp";
import { LoadingRows } from "./loading";
import { DotStatus, ResourceEmpty } from "./resource-ui";

const kinds = { invitation: "組織・アプリへの招待", "sign-in": "ログイン確認コード", "password-reset": "パスワード再設定" };
type Message = { id: string; kind: keyof typeof kinds; createdAt: string; recipient: string; sent: boolean };

export function UserEmails({ subject }: { subject: string }) {
  const [page, setPage] = useState(1);
  const result = useQuery({
    queryKey: ["user-emails", subject, page],
    queryFn: () => environmentApi<{ items: Message[]; hasMore: boolean }>(
      "/account-emails?" + new URLSearchParams({ subject, page: String(page) })),
  });
  if (result.isError) return <ListError query={result} title="メール履歴を読み込めませんでした。" />;
  if (result.isPending) return <LoadingRows count={3} />;
  const { items, hasMore } = result.data;
  if (!items.length && page === 1) return <ResourceEmpty icon={Mail} title="記録されている送信履歴はありません" />;
  return <>
    <Card padding={0} className="resource-table mail-table">
      <Table className={adminListTable} aria-label="メール送信履歴">
        <TableHeader><TableRow>
          <TableHeaderCell className="w-56">種類</TableHeaderCell>
          <TableHeaderCell>宛先</TableHeaderCell>
          <TableHeaderCell className="w-36">送信結果</TableHeaderCell>
          <TableHeaderCell className="w-36">送信日時</TableHeaderCell>
        </TableRow></TableHeader>
        <TableBody>{items.map(item => <TableRow key={item.id}>
          <TableCell>{kinds[item.kind]}</TableCell>
          <TableCell><span className="break-all">{item.recipient}</span></TableCell>
          <TableCell><DotStatus active={item.sent} label={item.sent ? "送信済み" : "送信失敗"} /></TableCell>
          <TableCell><ListTimestamp value={item.createdAt} /></TableCell>
        </TableRow>)}</TableBody>
      </Table>
    </Card>
    <ListPagination page={page} hasMore={hasMore} onPageChange={setPage} />
  </>;
}
