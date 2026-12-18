import { BreadcrumbItem, Breadcrumbs } from "@astryxdesign/core/Breadcrumbs";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { LayoutContent } from "@astryxdesign/core/Layout";
import { Tab, TabList } from "@astryxdesign/core/TabList";
import { useToast } from "@astryxdesign/core/Toast";
import { useNavigate, useRouter } from "@tanstack/react-router";
import type { LucideIcon } from "lucide-react";
import type { ComponentProps, MouseEvent, ReactNode } from "react";
import { ActionDialog } from "./action-dialog";
import type { adminSearch } from "./admin-search";

type Destination = ReturnType<typeof adminSearch>;

export function useResourceLink() {
  const router = useRouter();
  const navigate = useNavigate();
  return (search: Destination) => ({
    href: router.buildLocation({ to: "/", search }).publicHref,
    onClick(event: MouseEvent) {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
      event.preventDefault();
      void navigate({ to: "/", search });
    },
  });
}

export function ResourceEmpty({ icon: Icon, title, action }: { icon: LucideIcon; title: string; action?: ReactNode }) {
  return <EmptyState className="resource-empty" data-has-action={Boolean(action)} title={title}
    icon={<Icon size={32} strokeWidth={1.5} aria-hidden="true" className="text-(--color-text-secondary)" />}
    actions={action} />;
}

export function ResourceTabs({ label, tabs, current, destination }: {
  label: string; tabs: Record<string, string>; current: string; destination: (key: string) => Destination;
}) {
  const link = useResourceLink();
  return <TabList className="resource-tabs" aria-label={label} value={current} overflow="scroll" hasDivider
    onChange={() => { /* Navigation uses the tab's href, including modified clicks. */ }}>
    {Object.entries(tabs).map(([key, title]) =>
      <Tab key={key} value={key} label={title} {...link(destination(key))} />)}
  </TabList>;
}

export function ListHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return <div className="resource-list-header">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Heading level={1}>{title}</Heading>
      {action}
    </div>
    {description && <p className="mt-2 text-sm text-(--color-text-secondary)">{description}</p>}
  </div>;
}

export function CopyValue({ value, label, wrap }: { value: string; label: string; wrap?: boolean }) {
  const toast = useToast();
  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      toast({ body: label + "をコピーしました。" });
    } catch {
      toast({ type: "error", body: "コピーできませんでした。値を選択してコピーしてください。" });
    }
  }
  return <Button size="sm" type="button" variant="ghost" className={wrap ? "resource-copy resource-url" : "resource-copy"} label={label + "をコピー"}
    onClick={event => { event.stopPropagation(); void copy(); }}>
    {wrap ? <span className="whitespace-normal wrap-anywhere select-text">{value}</span> :
      <code title={value} className="truncate select-text">{value}</code>}
  </Button>;
}

export function DetailHeader({ parent, back, name, id, idLabel, avatar, subtitle, actions }: {
  parent: string; back: Destination; name: string; id: string; idLabel: string;
  avatar?: ReactNode; subtitle?: ReactNode; actions?: ReactNode;
}) {
  const link = useResourceLink();
  return <div className="resource-summary" data-avatar={Boolean(avatar)}>
    <Breadcrumbs aria-label="パンくず">
      <BreadcrumbItem {...link(back)}>{parent}</BreadcrumbItem>
      <BreadcrumbItem isCurrent>{parent}の詳細</BreadcrumbItem>
    </Breadcrumbs>
    <div className="mt-4 flex flex-wrap items-center gap-4">
      {avatar && <div className="shrink-0">{avatar}</div>}
      <div className="min-w-0 flex-1 basis-48">
        <Heading level={1} className="wrap-anywhere">{name}</Heading>
        <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-(--color-text-secondary)">
          <CopyValue value={id} label={idLabel} />
          {subtitle && <span className="min-w-0 wrap-anywhere">{subtitle}</span>}
        </div>
      </div>
      {actions}
    </div>
  </div>;
}

export function ResourceDialog({ children, ...props }: Omit<ComponentProps<typeof ActionDialog>, "padding" | "className">) {
  return <ActionDialog {...props} padding={6} className="resource-dialog">
    <LayoutContent padding={0} className="resource-dialog-body" label={props.title}>
      {children}
    </LayoutContent>
  </ActionDialog>;
}

export function ResourceSection({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <section className="resource-section">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <Heading level={2}>{title}</Heading>
      {action}
    </div>
    {children}
  </section>;
}

export function DetailCard({ title, children, action, danger }: {
  title: string; children: ReactNode; action?: ReactNode; danger?: boolean;
}) {
  return <Card padding={0} className={danger ? "resource-card resource-danger" : "resource-card"}>
    <Heading level={2}>{title}</Heading>
    {children}
    {action && <div className="flex flex-wrap items-center gap-2">{action}</div>}
  </Card>;
}

export function Fields({ values }: { values: Record<string, ReactNode> }) {
  return <dl className="resource-fields">
    {Object.entries(values).map(([key, value]) => <div key={key}>
      <dt>{key}</dt>
      <dd>{value || "—"}</dd>
    </div>)}
  </dl>;
}

export function DotStatus({ active, label }: { active: boolean; label?: string }) {
  return <span className="resource-status" data-active={active}>{label ?? (active ? "有効" : "無効")}</span>;
}

export function DialogActions({ onClose, submit = "変更を保存", pending, disabled, danger, start }: {
  onClose: () => void; submit?: string; start?: ReactNode; pending?: boolean; disabled?: boolean; danger?: boolean;
}) {
  return <div className="idp-dialog-actions">
    {start && <div className="mr-auto max-[480px]:basis-full">{start}</div>}
    <Button type="button" size="sm" variant="secondary" label="キャンセル" onClick={onClose} isDisabled={pending} />
    <Button type="submit" size="sm" variant={danger ? "destructive" : "primary"} className={danger ? undefined : "resource-primary"}
      label={submit} isLoading={pending} isDisabled={disabled || pending} />
  </div>;
}
