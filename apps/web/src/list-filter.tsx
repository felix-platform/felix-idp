import { Button } from "@astryxdesign/core/Button";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSubMenu } from "@astryxdesign/core/DropdownMenu";
import { IconButton } from "@astryxdesign/core/IconButton";
import { useNavigate } from "@tanstack/react-router";
import type { ListFilters } from "./admin-search";
import { Check, ListFilter as FilterIcon, X, type LucideIcon } from "lucide-react";
import { useRef, useState } from "react";
import { FormTextInput } from "./form-text-input";

export function useUpdateFilters() {
  const navigate = useNavigate({ from: "/" });
  return (patch: ListFilters & { organization?: string }) => {
    void navigate({ to: "/", replace: true, resetScroll: false, search: current => ({ ...current, ...patch }) });
  };
}

export type Filter = {
  label: string;
  icon: LucideIcon;
  options: Record<string, string>;
  value: string;
  onChange: (value: string) => void;
  searchLabel?: string;
};

function useFilterMenu(filter: Filter) {
  const [term, setTerm] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const { label, searchLabel, options, value, onChange } = filter;
  const search = term.trim().toLocaleLowerCase();
  const items = Object.entries(options).filter(([key, text]) =>
    (!search || (key && (text.toLocaleLowerCase().includes(search) || key.toLocaleLowerCase().includes(search)))));
  return {
    onOpenChange(open: boolean) {
      if (!open) setTerm("");
      else if (searchLabel) requestAnimationFrame(() => input.current?.focus());
    },
    menuWidth: searchLabel ? 272 : undefined,
    header: searchLabel && <FormTextInput ref={input} label={searchLabel} type="search" isLabelHidden
      startIcon="search" placeholder={searchLabel} value={term} onChange={setTerm} maxLength={100} />,
    children: items.length ? items.map(([key, name]) => (
      <DropdownMenuItem key={key} onClick={() => onChange(key)} label={
        <span className="flex max-w-[min(16rem,75vw)] items-center gap-3">
          <span className="min-w-0 whitespace-normal wrap-anywhere">{name}</span>
          {key === value && <><span className="sr-only">（選択中）</span><Check aria-hidden="true" size={14} className="ml-auto shrink-0" /></>}
        </span>
      } />
    )) : <DropdownMenuItem isDisabled label={`一致する${label}はありません。`} />,
  };
}

export function ListFilter({ className, ...filter }: Filter & { className?: string }) {
  const { label, icon: Icon, options, value, onChange } = filter;
  const menu = useFilterMenu(filter);
  const current = options[value] ?? "";
  const trigger = <DropdownMenu presentation="popover" placement="below" alignment="start" {...menu}
    renderTrigger={props => (
      <Button variant="ghost" size="sm" type="button" {...props} className={className ?? "resource-filter-trigger"}
        data-filtered={Boolean(value)} label={`${label}で絞り込み：${current}`}>
        <span className="inline-flex min-w-0 max-w-full items-center gap-1.5 whitespace-nowrap align-middle">
          {(!value || className) && <Icon aria-hidden="true" size={15} className="shrink-0" />}
          <span className="truncate">{value && !className
            ? <>{label}：<span className="resource-filter-value">{current}</span></>
            : value ? current : label}</span>
        </span>
      </Button>
    )} />;
  if (className) return trigger;
  return <div className="resource-filter" data-active={Boolean(value)}>
    {value && <IconButton variant="ghost" size="sm" type="button" label={label + "の絞り込みを解除"}
      className="resource-filter-remove" icon={<X size={13} aria-hidden="true" />} onClick={() => onChange("")} />}
    {trigger}
  </div>;
}

function FilterSubMenu({ filter }: { filter: Filter }) {
  const menu = useFilterMenu(filter);
  return <DropdownMenuSubMenu label={filter.label} icon={<filter.icon size={15} />} {...menu} />;
}

export function MoreFilters({ filters }: { filters: Filter[] }) {
  const available = filters.filter(filter => !filter.value);
  return <>
    {filters.filter(filter => filter.value).map(filter => <ListFilter key={filter.label} {...filter} />)}
    {available.length > 0 && <DropdownMenu presentation="popover" placement="below" alignment="start"
      renderTrigger={props => <Button size="sm" variant="ghost" type="button" {...props}
        className="resource-filter-trigger" label="その他の絞り込み">
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap align-middle">
          <FilterIcon size={15} aria-hidden="true" />その他の絞り込み
        </span>
      </Button>}>
      {available.map(filter => <FilterSubMenu key={filter.label} filter={filter} />)}
    </DropdownMenu>}
  </>;
}
