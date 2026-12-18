import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { TableHeaderCell } from "@astryxdesign/core/Table";
import { useSearch } from "@tanstack/react-router";
import type { SortField } from "./admin-search";
import { useUpdateFilters } from "./list-filter";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { FormTextInput } from "./form-text-input";

export function ListSearch({ label, value, onChange }: {
  label: string; value: string; onChange: (value: string) => void;
}) {
  return <FormTextInput label={label} isLabelHidden type="search" startIcon="search"
    placeholder={label} maxLength={254} value={value} onChange={onChange}
    containerClassName="w-full sm:max-w-xs" />;
}

export function useListSort({ members = false, initialOrder = "desc", onChange }: {
  members?: boolean; initialOrder?: "asc" | "desc"; onChange?: () => void;
} = {}) {
  const search = useSearch({ from: "/" });
  const update = useUpdateFilters();
  const field = (members ? search.memberSortField : search.sortField) ?? "createdAt";
  const order = (members ? search.memberOrder : search.order) ?? initialOrder;
  function toggle(next: SortField) {
    const ascending = field === next ? order === "desc" : next === "name";
    const direction = ascending ? "asc" : "desc";
    update(members ? { memberSortField: next, memberOrder: direction } : { sortField: next, order: direction });
    onChange?.();
  }
  return { field, order, toggle };
}

export function SortHeader({ sort, field, label, className }: {
  sort: ReturnType<typeof useListSort>; field: SortField; label: string; className: string;
}) {
  const active = sort.field === field;
  const direction = sort.order === "desc" ? "descending" : "ascending";
  const Arrow = sort.order === "desc" ? ArrowDown : ArrowUp;
  return <TableHeaderCell scope="col" className={className} aria-sort={active ? direction : undefined}>
    <Button type="button" size="sm" variant="ghost" className="px-0! whitespace-nowrap"
      label={label} onClick={() => sort.toggle(field)} endContent={active && <Arrow aria-hidden="true" size={14} />} />
  </TableHeaderCell>;
}

export function CreateButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <Button type="button" variant="primary" aria-haspopup="dialog" label={label}
    icon={<Plus size={16} aria-hidden="true" />} onClick={onClick} />;
}

export function ListError({ query, title }: {
  query: { isFetching: boolean; refetch: () => Promise<unknown> }; title: string;
}) {
  return <div className="flex flex-wrap items-center gap-3">
    <Banner status="error" role="alert" title={title} />
    <Button type="button" size="sm" variant="secondary" label="再読み込み"
      isDisabled={query.isFetching} onClick={() => void query.refetch()} />
  </div>;
}

export function ListPagination({ page, hasMore, onPageChange, inDialog }: {
  inDialog?: boolean;
  page: number; hasMore?: boolean; onPageChange: (page: number) => void;
}) {
  if (page === 1 && !hasMore) return null;
  function move(next: number) {
    onPageChange(next);
    if (inDialog) return;
    document.getElementById("console-content")?.focus({ preventScroll: true });
    window.scrollTo({ top: 0, behavior: "instant" });
  }
  return <nav aria-label="ページ切り替え" className="mt-4 flex items-center justify-end gap-3 text-sm">
    <Button type="button" variant="secondary" size="sm" label="前へ" isDisabled={page === 1} onClick={() => move(page - 1)} />
    <span aria-live="polite">{page} ページ</span>
    <Button type="button" variant="secondary" size="sm" label="次へ" isDisabled={!hasMore} onClick={() => move(page + 1)} />
  </nav>;
}
