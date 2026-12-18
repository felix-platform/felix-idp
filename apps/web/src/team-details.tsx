import { useToast } from "@astryxdesign/core/Toast";
import { Banner } from "@astryxdesign/core/Banner";
import { Heading } from "@astryxdesign/core/Heading";
import { LoadingRows } from "./loading";
import { Button } from "@astryxdesign/core/Button";
import { useRef, useState } from "react";
import { useWorkspace, workspaceDirectory } from "./admin-workspace";
import { WorkspaceEditDialog, type WorkspaceEditTarget } from "./workspace-edit";

type Edit = (target: WorkspaceEditTarget, trigger: HTMLElement) => void;
const panel = "overflow-hidden rounded-xl border border-(--color-border) bg-(--color-background-surface)";
const panelHeading = "flex min-h-14 flex-wrap items-center justify-between gap-2 border-b border-(--color-border) px-4 py-3 sm:px-5";

export function TeamDetails({ admin }: { admin: boolean }) {
  const workspace = useWorkspace();
  const toast = useToast();
  const [editTarget, setEditTarget] = useState<WorkspaceEditTarget | null>(null);
  const editTrigger = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const active = workspace.data?.consoleEnvironment ?? workspace.data?.currentEnvironment;
  const editable = admin && workspace.data?.canManage !== false;
  const organization = workspace.data && workspaceDirectory(workspace.data).find(org => org.name === active?.organizationName);
  const openEdit: Edit = (target, trigger) => {
    editTrigger.current = trigger;
    setEditTarget(target);
  };

  return <section aria-labelledby="team-details-heading" className="flex min-w-0 flex-col gap-7">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <Heading level={1} id="team-details-heading" ref={heading} tabIndex={-1} className="text-[1.75rem] font-semibold tracking-tight">チーム設定</Heading>
    </header>
    {workspace.error && <Banner status="error" role="alert" title={workspace.error.message} />}
    {workspace.isPending && <LoadingRows count={3} />}
    {organization && <section className={panel} aria-label={`${organization.name}のチーム詳細`}>
      <header className={panelHeading}>
        <h2 className="font-semibold">チームの詳細</h2>
        {editable && <Button
          type="button"
          variant="secondary"
          size="sm"
          aria-label={`${organization.name}の詳細を編集`}
          onClick={(event) =>
            openEdit({ type: "organization", id: organization.id, name: organization.name }, event.currentTarget)
          }
          label="詳細を編集"
        />}
      </header>
      <dl className="grid gap-1 px-4 py-4 text-sm sm:grid-cols-[10rem_minmax(0,1fr)] sm:px-5">
        <dt className="text-(--color-text-secondary)">組織名</dt>
        <dd className="font-medium [overflow-wrap:anywhere]">{organization.name}</dd>
      </dl>
    </section>}
    {editTarget && <WorkspaceEditDialog target={editTarget} onClose={() => setEditTarget(null)}
      returnFocus={() => editTrigger.current?.isConnected ? editTrigger.current : heading.current ?? false}
      onSaved={label => { setEditTarget(null); toast({ body: `${label}を更新しました。` }); }} />}
  </section>;
}
