import { IconButton } from "@astryxdesign/core/IconButton";
import { Popover } from "@astryxdesign/core/Popover";
import { Card } from "@astryxdesign/core/Card";
import { Table, TableBody, TableCell, TableHeader, TableHeaderCell, TableRow } from "@astryxdesign/core/Table";
import { Button } from "@astryxdesign/core/Button";
import { useQuery } from "@tanstack/react-query";
import { Activity, ChevronRight, Plus, X } from "lucide-react";
import { useEffect, useState } from "react";
import { environmentApi } from "./admin-api";
import { adminListTable } from "./admin-list-table";
import { auditLabels, type AuditEvent } from "./audit-labels";
import { FormTextInput } from "./form-text-input";
import { ListError, ListPagination, ListSearch } from "./list-controls";
import { ListFilter } from "./list-filter";
import { ListTimestamp } from "./list-timestamp";
import { LoadingRows } from "./loading";
import { DateFilter, type DateRange } from "./resource-date";
import { CopyValue, Fields, ResourceDialog, ResourceEmpty } from "./resource-ui";

const auditFilters = { actor: "実行者名・メール", actorId: "実行者ID", target: "対象" };

function EventFilter({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(value);
  return <div className="resource-filter" data-active={!!value}>
    {value && <IconButton variant="ghost" size="sm" type="button" label={label + "の絞り込みを解除"}
      className="resource-filter-remove" icon={<X size={13} aria-hidden="true" />} onClick={() => onChange("")} />}
    <Popover label={label + "で絞り込み"} width={280} padding={4} placement="below" alignment="start"
      isOpen={open} onOpenChange={show => { setOpen(show); if (show) setText(value); }} hasCloseButton={false}
      content={<form className="flex flex-col gap-3" onSubmit={event => {
        event.preventDefault();
        onChange(text.trim());
        setOpen(false);
      }}>
        <FormTextInput label={label} value={text} onChange={setText} maxLength={254} placeholder="部分一致で検索" />
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="secondary" type="button" label="キャンセル" onClick={() => setOpen(false)} />
          <Button size="sm" type="submit" label="適用" isDisabled={!text.trim() && !value} />
        </div>
      </form>}>
      {props => <Button {...props} size="sm" variant="ghost" className="resource-filter-trigger" type="button"
        data-filtered={!!value} label={label + "で絞り込み"}>
        <span className="inline-flex max-w-full items-center gap-1.5 whitespace-nowrap align-middle">
          {!value && <Plus aria-hidden="true" size={15} />}{label}
          {value && <span className="resource-filter-value max-w-36 truncate">{value}</span>}
        </span>
      </Button>}
    </Popover>
  </div>;
}

export function ResourceEvents({ subject, organizationId }: { subject: string; organizationId?: never } | { organizationId: string; subject?: never }) {
  const [action, setAction] = useState("");
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [search, setSearch] = useState("");
  const [term, setTerm] = useState("");
  const [date, setDate] = useState<DateRange>();
  const [event, setEvent] = useState<AuditEvent>();
  const [cursors, setCursors] = useState<string[]>([]);
  useEffect(() => {
    if (search.trim() === term) return;
    const timer = window.setTimeout(() => { setTerm(search.trim()); setCursors([]); }, 250);
    return () => window.clearTimeout(timer);
  }, [search, term]);
  const params = new URLSearchParams(subject ? { subject } : { organizationId: organizationId! });
  if (date) { params.set("from", date.from); params.set("to", date.to); }
  if (action) params.set("action", action);
  if (term) params.set("q", term);
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  if (cursors.length) params.set("before", cursors.at(-1)!);
  const events = useQuery({
    queryKey: ["admin-audit", params.toString()],
    queryFn: () => environmentApi<{ events: AuditEvent[]; next: string | null }>(`/audit?${params}`),
  });
  const options = Object.fromEntries(Object.entries(auditLabels).filter(([key]) => subject
    ? /^(account\.|app\.(sign_in|mfa_)|customer_organization\.(member|role)|invitation\.accepted$)/.test(key)
    : /^(customer_organization\.|directory\.|invitation\.|app\.access_policy$)/.test(key)));
  const next = events.data?.next;
  return <>
    <div className="resource-toolbar">
      <ListSearch label="イベントID・種別・対象で検索" value={search} onChange={setSearch} />
      <ListFilter label="イベント" searchLabel="イベントを検索" value={action} icon={Plus} options={{ "": "すべてのイベント", ...options }}
        onChange={key => { setCursors([]); setAction(key); }} />
      <DateFilter label="日時" range={date} onChange={value => { setDate(value); setCursors([]); }} />
      {Object.entries(auditFilters).map(([key, label]) =>
        <EventFilter key={key} label={label} value={filters[key] ?? ""} onChange={value => {
          setFilters(old => ({ ...old, [key]: value }));
          setCursors([]);
        }} />)}
      {(search || Object.values(filters).some(Boolean) || action || date) && <Button size="sm" variant="ghost" label="クリア" onClick={() => { setAction(""); setDate(undefined); setCursors([]); setFilters({}); setSearch(""); setTerm(""); }} />}
    </div>
    {events.isPending ? <LoadingRows /> : events.isError ? <ListError query={events} title="イベントを取得できませんでした。" />
      : !events.data.events.length ? <Card padding={0} className="resource-table event-table"><ResourceEmpty icon={Activity} title="イベントはありません。" /></Card> :
        <Card padding={0} className="resource-table event-table">
          <Table className={adminListTable} aria-label="イベント">
            <TableHeader><TableRow>
              <TableHeaderCell>イベント</TableHeaderCell>
              <TableHeaderCell>操作したアカウント</TableHeaderCell>
              <TableHeaderCell className="w-36">日時</TableHeaderCell>
              <TableHeaderCell className="w-10"><span className="sr-only">詳細</span></TableHeaderCell>
            </TableRow></TableHeader>
            <TableBody>{events.data.events.map(item => <TableRow key={item.id}>
              <TableCell className="wrap-anywhere">
                <Button variant="ghost" size="sm" className="resource-row-link px-0!" aria-haspopup="dialog"
                  label={auditLabels[item.action] ?? item.action} onClick={() => setEvent(item)} />
              </TableCell>
              <TableCell className="wrap-anywhere">{item.actorLabel || "—"}</TableCell>
              <TableCell><ListTimestamp value={item.createdAt} /></TableCell>
              <TableCell><ChevronRight size={16} className="resource-chevron" aria-hidden="true" /></TableCell>
            </TableRow>)}</TableBody>
          </Table>
        </Card>}
    <ListPagination page={cursors.length + 1} hasMore={!!next} onPageChange={page => {
      setCursors(page <= cursors.length ? cursors.slice(0, -1) : next ? [...cursors, next] : cursors);
    }} />
    {event && <ResourceDialog open title="イベントの詳細" onClose={() => setEvent(undefined)} width={600}>
      <Fields values={{
        操作: auditLabels[event.action] ?? event.action,
        日時: <ListTimestamp value={event.createdAt} format="inline" />,
        操作したアカウント: event.actorLabel,
        実行者ID: event.actor && <CopyValue label="実行者ID" value={event.actor} wrap />,
        対象: event.target && <CopyValue label="対象" value={event.target} wrap />,
        イベント種別: <CopyValue label="イベント種別" value={event.action} wrap />,
        イベントID: <CopyValue label="イベントID" value={event.id} />,
      }} />
      <div className="idp-dialog-actions"><Button size="sm" variant="secondary" label="完了" onClick={() => setEvent(undefined)} /></div>
    </ResourceDialog>}
  </>;
}
