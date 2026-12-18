import { Button } from "@astryxdesign/core/Button";
import { Popover } from "@astryxdesign/core/Popover";
import type { ISODateString } from "@astryxdesign/core/Calendar";
import { DateInput } from "@astryxdesign/core/DateInput";
import { CalendarDays } from "lucide-react";
import { useRef, useState } from "react";
import { ActionDialog } from "./action-dialog";
import { ListFilter, type Filter } from "./list-filter";

type Range = { key: string; from: string; to: string; start?: ISODateString; end?: ISODateString };
export type DateRange = Range | undefined;

function midnight(date: Date, offset = 0) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset).toISOString();
}

function recent(days: string): Range {
  const today = new Date();
  return { key: days, from: midnight(today, 1 - Number(days)), to: midnight(today, 1) };
}

function custom(start: ISODateString, end: ISODateString): Range {
  return { key: "custom", start, end, from: midnight(new Date(start + "T00:00")), to: midnight(new Date(end + "T00:00"), 1) };
}

export function readCreated(value?: string): DateRange {
  if (!value) return;
  if (/^(?:1|7|14|30)d$/.test(value)) return recent(value.slice(0, -1));
  const [start, end] = value.split("..") as ISODateString[];
  for (const day of [start, end]) {
    if (!day || day < "1000-01-01") return;
    const date = new Date(day);
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) return;
  }
  if (start <= end) return custom(start, end);
}

export function writeCreated(range: DateRange) {
  if (!range) return undefined;
  return range.key === "custom" ? range.start + ".." + range.end : range.key + "d";
}

export function matchesDate(value: string | null, range: DateRange) {
  return !range || Boolean(value && value >= range.from && value < range.to);
}

type Props = {
  range: DateRange; onChange: (range: DateRange) => void; label?: string;
};

export function DateFilter(props: Props) {
  const anchor = useRef<HTMLDivElement>(null!);
  const { filter, open, setOpen, form } = useDateFilter(props);
  return <div ref={anchor} className="max-w-full">
    <ListFilter {...filter} />
    <Popover anchorRef={anchor} label={filter.label + "の範囲を指定"} placement="below" alignment="start"
      width={248} padding={4} isOpen={open} onOpenChange={setOpen} hasCloseButton={false} content={form} />
  </div>;
}

export function useDateFilter({ range, onChange, label = "作成日" }: Props) {
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState<ISODateString>();
  const [end, setEnd] = useState<ISODateString>();
  const [invalid, setInvalid] = useState({ start: false, end: false });
  function choose(key: string) {
    if (!key) return onChange(undefined);
    if (key === "custom") {
      setInvalid({ start: false, end: false });
      setStart(range?.start);
      setEnd(range?.end);
      setOpen(true);
      return;
    }
    onChange(recent(key));
  }
  const valid = !!start && !!end && !invalid.start && !invalid.end && start <= end;
  const filter: Filter = { label, icon: CalendarDays, value: range?.key ?? "", onChange: choose,
    options: { "": "すべての期間", "1": "今日", "7": "過去7日間", "14": "過去14日間", "30": "過去30日間",
        custom: range?.start ? range.start + " 〜 " + range.end : "期間を指定" },
  };
  const form = open && <form onSubmit={event => {
    event.preventDefault();
    if (!valid) return;
    onChange(custom(start, end));
    setOpen(false);
  }}>
    <div className="grid gap-3">
      <DateInput label="開始日" isRequired value={start} onChange={setStart} max={end}
        onEntryErrorChange={error => setInvalid(old => ({ ...old, start: !!error }))} />
      <DateInput label="終了日" isRequired value={end} onChange={setEnd} min={start}
        onEntryErrorChange={error => setInvalid(old => ({ ...old, end: !!error }))} />
      <div className="flex justify-end gap-2">
        <Button size="sm" type="button" variant="secondary" label="キャンセル" onClick={() => setOpen(false)} />
        <Button size="sm" type="submit" label="適用" isDisabled={!valid} />
      </div>
    </div>
  </form>;
  const dialog = <ActionDialog open={open} title={label + "の範囲を指定"} width={340} onClose={() => setOpen(false)}>
    {form}
  </ActionDialog>;
  return { filter, dialog, form, open, setOpen };
}
