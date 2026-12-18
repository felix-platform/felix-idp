import { IconButton } from "@astryxdesign/core/IconButton";
import { ManagedCreateDialog } from "./managed-create";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { Combobox } from "@base-ui/react/combobox";
import { Button } from "@astryxdesign/core/Button";
import { DropdownMenu, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem } from "@astryxdesign/core/DropdownMenu";
import { useQuery } from "@tanstack/react-query";
import { Box, Check, ChevronRight, ChevronsUpDown, CircleHelp, Ellipsis, Pencil, Plus, Search } from "lucide-react";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { api, environmentHref, selectedEnvironment } from "./admin-api";
import { WorkspaceCreateDialog, workspaceKey, type WorkspaceCreateTarget, type WorkspaceCreateResult } from "./workspace-create";
import { WorkspaceEditDialog, editLabels, type WorkspaceEditTarget, type EnvironmentKind } from "./workspace-edit";
import "./workspace-switcher.css";

type Environment = { name: string; issuer: string; kind?: EnvironmentKind | null };
export type Project = { id: string; name: string; environments: Environment[] };
type Organization = { id: string; name: string; projects: Project[] };
export type Workspace = {
  managedProjects?: boolean;
  canManage?: boolean;
  projectOnly?: boolean;
  linkedProjects?: { name: string; issuer: string }[];
  currentIssuer: string;
  currentEnvironment: { organizationName: string; projectName: string; name: string; kind?: EnvironmentKind | null };
  consoleIssuer?: string;
  defaultIssuer?: string;
  includeLocal?: boolean;
  consoleEnvironment?: Workspace["currentEnvironment"];
  managedEnvironments?: Environment[];
  organizations: Organization[];
  activeAdminCount?: number;
};

export { workspaceKey };
export function useWorkspace() {
  return useQuery({ queryKey: workspaceKey, queryFn: () => api<Workspace>("/workspace"), retry: false });
}

export function workspaceDirectory(workspace: Workspace) {
  if (workspace.managedProjects) return workspace.organizations;
  const organizations = workspace.organizations.map(organization => ({
    ...organization,
    projects: organization.projects.map(project => ({ ...project, environments: [...project.environments] })),
  }));
  const { organizationName, projectName, name, kind } = workspace.consoleEnvironment ?? workspace.currentEnvironment;
  const { consoleIssuer, defaultIssuer, currentIssuer, includeLocal, managedEnvironments = [] } = workspace;
  const local = { name, kind, issuer: consoleIssuer ?? currentIssuer };
  const entries = !defaultIssuer || includeLocal ? [local, ...managedEnvironments] : managedEnvironments;
  for (const entry of entries) {
    if (currentContext(organizations, entry.issuer)) continue;
    let organization = organizations.find(item => item.name === organizationName);
    if (!organization) {
      organization = { id: "current-organization", name: organizationName, projects: [] };
      organizations.unshift(organization);
    }
    let project = organization.projects.find(item => item.name === projectName);
    if (!project) {
      project = { id: "current-project", name: projectName, environments: [] };
      organization.projects.unshift(project);
    }
    project.environments.unshift(entry);
  }
  return organizations;
}

function currentContext(organizations: Organization[], issuer: string) {
  for (const organization of organizations) {
    for (const project of organization.projects) {
      const environment = project.environments.find(item => item.issuer === issuer);
      if (environment) return { organization, project, environment };
    }
  }
  return null;
}

function isSelectableEnvironment(workspace: Workspace, issuer: string) {
  return !workspace.defaultIssuer || issuer === workspace.defaultIssuer
    || (workspace.includeLocal === true && issuer === workspace.consoleIssuer)
    || Boolean(workspace.managedEnvironments?.some(environment => environment.issuer === issuer));
}

export function workspaceOrganizationName(workspace: Workspace) {
  return currentContext(workspace.organizations, workspace.consoleIssuer ?? workspace.currentIssuer)?.organization.name
    ?? (workspace.consoleEnvironment ?? workspace.currentEnvironment).organizationName;
}

type SwitcherPanel = { kind: "projects" } | { kind: "environments"; projectId?: string } | null;
type ProjectOption = { project: Project; organizationName: string };
type ProjectGroup = { id: string; label: string; items: ProjectOption[] };
type CreateIntent = { target: WorkspaceCreateTarget; projectId?: string };

const environmentKindLabels = {
  production: "本番環境",
  nonproduction: "非本番環境",
  unknown: "種別未設定",
};

function EnvironmentIcon({ kind, size = 16, className }: { kind?: EnvironmentKind | null; size?: number; className?: string }) {
  if (!kind) return <CircleHelp className={className} size={size} aria-hidden="true" />;
  const dashed = kind === "nonproduction";
  const color = dashed ? "text-(--color-text-secondary)!" : "text-teal-500!";
  return <Box className={`${className ?? ""} ${color}`} size={size} strokeLinecap={dashed ? "butt" : "round"}
    strokeDasharray={dashed ? "3 3" : undefined} aria-hidden="true" />;
}

function ProjectEnvironmentCounts({ environments }: { environments: Environment[] }) {
  const counts = { production: 0, nonproduction: 0, unknown: 0 };
  for (const environment of environments) counts[environment.kind ?? "unknown"] += 1;

  return (
    <span className="console-workspace-counts">
      {(["production", "nonproduction", "unknown"] as const).map(kind => {
        if (kind === "unknown" && !counts.unknown) return null;
        const label = environmentKindLabels[kind];
        return (
          <span key={kind} className="console-workspace-count" title={`${label} ${counts[kind]}件`}>
            <EnvironmentIcon kind={kind === "unknown" ? null : kind} size={15} />
            <span className="sr-only">{label} </span>
            <span>{counts[kind]}</span>
          </span>
        );
      })}
    </span>
  );
}

function WorkspaceRowActions({ target, popupRef, onEdit }: {
  target: WorkspaceEditTarget;
  popupRef: RefObject<HTMLDivElement | null>;
  onEdit: (target: WorkspaceEditTarget) => void;
}) {
  const label = `${editLabels[target.type]}「${target.name}」の操作`;
  function edit() {
    onEdit(target);
  }
  return <div role="gridcell" className="console-workspace-action-cell" onKeyDown={event => {
    const trigger = event.target instanceof HTMLButtonElement && event.target.getAttribute("aria-expanded") === "false";
    if (trigger && event.key === "Escape") return;
    if (trigger && event.key === "ArrowLeft") {
      event.preventDefault();
      popupRef.current?.querySelector("input")?.focus();
    }
    // A menu key must not also select the highlighted project or environment.
    event.stopPropagation();
  }}>
    <DropdownMenu
      presentation="popover"
      placement="below"
      alignment="end"
      renderTrigger={(props) => (
        <IconButton variant="ghost" size="sm"
          type="button"
          {...props}
          label={label}
          className="console-workspace-row-action"
          onFocus={(event) => {
            props.onFocus(event);
            event.stopPropagation();
          }}
         icon={<Ellipsis size={16} aria-hidden="true" />} />
      )}
    >
      <DropdownMenuItem onClick={edit} label="名前を変更" icon={<Pencil size={14} aria-hidden="true" />} />
    </DropdownMenu>
  </div>;
}

function WorkspacePickerContent({ kind, searchLabel, label, emptyMessage, createLabel, onCreate, finalFocus, popupRef, children }: {
  kind: "projects" | "environments";
  searchLabel: string;
  label: string;
  emptyMessage: string;
  createLabel?: string;
  onCreate: () => void;
  finalFocus: () => boolean;
  popupRef: RefObject<HTMLDivElement | null>;
  children: ReactNode;
}) {
  return (
    <Combobox.Portal className="console-workspace-portal">
      <Combobox.Positioner align="start" sideOffset={6}>
        <Combobox.Popup ref={popupRef} className="console-workspace-popup" data-kind={kind} aria-label={label} finalFocus={finalFocus}>
          <div className="console-workspace-search" onKeyDownCapture={event => {
            if (!(event.target instanceof HTMLInputElement) || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
            const input = event.target;
            // Only leave the search field at its right edge; all other arrows edit text natively.
            event.stopPropagation();
            if (event.key === "ArrowLeft" || event.nativeEvent.isComposing || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey
              || input.selectionStart !== input.value.length || input.selectionEnd !== input.selectionStart) return;
            const id = input.getAttribute("aria-activedescendant");
            const action = id && document.getElementById(id)?.closest('[role="row"]')?.querySelector<HTMLButtonElement>(".console-workspace-row-action");
            if (action) {
              event.preventDefault();
              action.focus();
            }
          }}>
            <Search size={16} aria-hidden="true" />
            <Combobox.Input className="w-full min-w-0 text-sm!" aria-label={searchLabel} placeholder={searchLabel} autoComplete="off" />
          </div>
          <Combobox.Empty className="console-workspace-empty">{emptyMessage}</Combobox.Empty>
          <Combobox.List className="console-workspace-list" aria-label={label}>{children}</Combobox.List>
          {createLabel && <div className="console-workspace-footer">
            <Button size="sm" variant="ghost" label={createLabel} icon={<Plus size={17} />}
              className="console-workspace-create" onClick={onCreate} />
          </div>}
        </Combobox.Popup>
      </Combobox.Positioner>
    </Combobox.Portal>
  );
}

function normalizedName(value: string) {
  return value.normalize("NFKC").toLocaleLowerCase("ja");
}

function ProjectSwitcher({ workspace }: { workspace: Workspace }) {
  const { currentIssuer, currentEnvironment, linkedProjects = [] } = workspace;
  const { organizationName, projectName } = currentEnvironment;
  const projects = [{ name: projectName, issuer: currentIssuer }, ...linkedProjects];
  function switchTo(issuer: string) {
    const project = linkedProjects.find(entry => entry.issuer === issuer);
    if (project) window.location.assign(project.issuer);
  }
  return <div className="console-workspace-switcher">
    <DropdownMenu presentation="popover" placement="below" alignment="start" menuWidth={256}
      header={<div className="truncate px-2 pt-1.5 text-xs text-(--color-text-secondary)">{organizationName}</div>}
      renderTrigger={props => (
        <Button variant="ghost" size="sm" type="button" {...props} className="console-workspace-trigger console-workspace-project sm:min-h-7! sm:text-sm!"
          label={`プロジェクトを切り替え（${projectName}）`}>
          <span className="console-workspace-trigger-text leading-normal">{projectName}</span>
          <ChevronsUpDown aria-hidden="true" className="console-workspace-chevron" />
        </Button>
      )}>
      <DropdownMenuRadioGroup label="プロジェクト" value={currentIssuer} onChange={switchTo}>
        {projects.map(project => <DropdownMenuRadioItem key={project.issuer} value={project.issuer}
          label={<span className="block truncate" title={project.name}>{project.name}</span>}
          description={projects.some(other => other !== project && other.name === project.name)
            ? new URL(project.issuer).host : undefined} />)}
      </DropdownMenuRadioGroup>
    </DropdownMenu>
  </div>;
}

export function WorkspaceSwitcher({ admin }: { admin: boolean }) {
  const workspace = useWorkspace();
  const [panel, setPanel] = useState<SwitcherPanel>(null);
  const [createIntent, setCreateIntent] = useState<CreateIntent | null>(null);
  const projectTrigger = useRef<HTMLButtonElement>(null);
  const environmentTrigger = useRef<HTMLButtonElement>(null);
  const dialogReturnFocus = useRef<HTMLButtonElement | null>(null);
  const projectPopup = useRef<HTMLDivElement>(null);
  const environmentPopup = useRef<HTMLDivElement>(null);
  const [editTarget, setEditTarget] = useState<WorkspaceEditTarget | null>(null);
  if (workspace.isPending) return <Skeleton width={104} height={18} />;
  if (!workspace.data) return selectedEnvironment()
    ? <a className="text-sm underline" href="/">既定の環境に戻る</a> : null;

  if (workspace.data.projectOnly) return <ProjectSwitcher workspace={workspace.data} />;
  const directory = workspace.data;
  const { currentIssuer, defaultIssuer, managedProjects } = directory;
  const canManage = admin && directory.canManage !== false;
  const selectable = (environment: Environment) => isSelectableEnvironment(directory, environment.issuer);
  const organizations = workspaceDirectory(workspace.data);
  const active = currentContext(organizations, currentIssuer);
  if (!active) return null;

  const groups: ProjectGroup[] = organizations.filter(organization => organization.projects.length).map(organization => ({
    id: organization.id,
    label: organization.name,
    items: organization.projects.map(project => ({ project, organizationName: organization.name })),
  }));
  const projectOptions = groups.flatMap(group => group.items);
  const activeProject = projectOptions.find(option => option.project.id === active.project.id);
  if (!activeProject) return null;
  const selectedProjectId = panel?.kind === "environments" ? panel.projectId : undefined;
  const selectedProject = projectOptions.find(option => option.project.id === selectedProjectId) ?? activeProject;
  const { project: environmentProject, organizationName } = selectedProject;
  const selectingOtherProject = environmentProject.id !== active.project.id;
  const environmentLabel = selectingOtherProject ? "環境を選択" : active.environment.name;
  const environments = environmentProject.environments.filter(selectable).sort(
    (a, b) => Number(b.kind === "production") - Number(a.kind === "production"),
  );

  const environmentNames = new Map<string, number>();
  for (const environment of environments) {
    const name = normalizedName(environment.name);
    environmentNames.set(name, (environmentNames.get(name) ?? 0) + 1);
  }

  function updatePanel(kind: NonNullable<SwitcherPanel>["kind"], open: boolean) {
    setPanel(current => {
      if (open) return current?.kind === kind ? current : { kind };
      return current?.kind === kind ? null : current;
    });
  }

  function openEnvironment(environment: Environment) {
    if (defaultIssuer) {
      if (!selectable(environment) || environment.issuer === (selectedEnvironment() ?? defaultIssuer)) return false;
      window.location.assign(environmentHref(environment.issuer, defaultIssuer));
      return true;
    }
    if (environment.issuer === currentIssuer || !URL.canParse(environment.issuer)) return false;
    const destination = new URL(environment.issuer);
    const localDevelopment = destination.protocol === "http:" && currentIssuer.startsWith("http://")
      && ["localhost", "127.0.0.1"].includes(destination.hostname);
    if (destination.origin !== environment.issuer || (destination.protocol !== "https:" && !localDevelopment)) return false;
    window.location.assign(destination.origin);
    return true;
  }

  function openCreate(target: WorkspaceCreateTarget, projectId?: string) {
    dialogReturnFocus.current = target.kind === "project" ? projectTrigger.current : environmentTrigger.current;
    setCreateIntent({ target, projectId });
    setPanel(null);
  }

  function openEdit(target: WorkspaceEditTarget) {
    dialogReturnFocus.current = target.type === "project" ? projectTrigger.current : environmentTrigger.current;
    setEditTarget(target);
    setPanel(null);
  }

  function created(result: WorkspaceCreateResult) {
    const projectId = result.kind === "project" ? result.projectId : createIntent?.projectId;
    dialogReturnFocus.current = null;
    setCreateIntent(null);
    setPanel({ kind: "environments", projectId });
  }

  return (
    <div className="console-workspace-switcher">
      <Combobox.Root<ProjectOption> grid open={panel?.kind === "projects"} items={groups} value={activeProject} loopFocus={false}
        itemToStringLabel={option => option.project.name} itemToStringValue={option => option.project.id}
        filter={(option, query) => [option.project.name, option.organizationName].some(value =>
          normalizedName(value).includes(normalizedName(query)))}
        onOpenChange={open => updatePanel("projects", open)}
        onValueChange={(option, details) => {
          if (!option || details.reason !== "item-press") return;
          if (managedProjects) {
            if (option.project.id === activeProject.project.id) { setPanel(null); return; }
            const available = option.project.environments.filter(selectable);
            const preferred = available.find(env => env.kind === active.environment.kind) ?? available[0];
            if (preferred) openEnvironment(preferred);
            return;
          }
          const production = option.project.environments.find(environment => environment.kind === "production" && selectable(environment));
          if (production && openEnvironment(production)) return;
          setPanel({ kind: "environments", projectId: option.project.id });
        }}>
        <Combobox.Trigger ref={projectTrigger} className="console-workspace-trigger console-workspace-project sm:min-h-7! sm:text-sm!"
          aria-label={`プロジェクト（${environmentProject.name}）`}>
          <span className="console-workspace-trigger-text leading-normal">{environmentProject.name}</span>
          <ChevronsUpDown aria-hidden="true" className="console-workspace-chevron" />
        </Combobox.Trigger>
        <WorkspacePickerContent popupRef={projectPopup} kind="projects" searchLabel="プロジェクトを検索" label="プロジェクト"
          emptyMessage="該当するプロジェクトはありません。" createLabel={canManage ? "プロジェクトを作成" : undefined}
          finalFocus={() => !createIntent && !editTarget && panel?.kind !== "environments"}
          onCreate={() => openCreate({ kind: "project", organizationName: activeProject.organizationName })}>
          <Combobox.Collection>
            {(group: ProjectGroup) => (
              <Combobox.Group key={group.id} items={group.items} className="console-workspace-group">
                {groups.length > 1 && <Combobox.GroupLabel className="console-workspace-group-label">{group.label}</Combobox.GroupLabel>}
                <Combobox.Collection>
                  {(option: ProjectOption) => (
                    <Combobox.Row key={option.project.id} className="console-workspace-row">
                      <Combobox.Item value={option} className="console-workspace-option console-workspace-project-option flex min-h-14! w-full min-w-0 items-center gap-2 text-sm!">
                        <span className="console-workspace-project-summary gap-1!">
                          <span className="console-workspace-option-name">{option.project.name}</span>
                          <ProjectEnvironmentCounts environments={option.project.environments} />
                        </span>
                        <Combobox.ItemIndicator className="absolute right-2"><Check size={16} aria-hidden="true" /></Combobox.ItemIndicator>
                      </Combobox.Item>
                      {canManage && !managedProjects && <WorkspaceRowActions popupRef={projectPopup} onEdit={openEdit}
                        target={{ type: "project", id: option.project.id, name: option.project.name }} />}
                    </Combobox.Row>
                  )}
                </Combobox.Collection>
              </Combobox.Group>
            )}
          </Combobox.Collection>
        </WorkspacePickerContent>
      </Combobox.Root>

      <span className="console-workspace-divider" aria-hidden="true">/</span>

      <Combobox.Root<Environment> grid open={panel?.kind === "environments"} items={environments} loopFocus={false}
        value={selectingOtherProject ? null : active.environment}
        itemToStringLabel={option => option.name} itemToStringValue={option => option.issuer}
        filter={(option, query) => [option.name, option.issuer].some(value => normalizedName(value).includes(normalizedName(query)))}
        onOpenChange={open => updatePanel("environments", open)}
        onValueChange={(option, details) => {
          if (option && details.reason === "item-press") openEnvironment(option);
        }}>
        <Combobox.Trigger ref={environmentTrigger} className="console-workspace-trigger console-workspace-environment sm:min-h-7! sm:text-sm! max-w-[clamp(5.25rem,55%,12rem)]! shrink-0"
          aria-label={selectingOtherProject ? environmentLabel : `環境（${environmentLabel}）`}>
          {selectingOtherProject ? <Box aria-hidden="true" className="console-workspace-box" />
            : <EnvironmentIcon kind={active.environment.kind} className="console-workspace-box" />}
          <span className="console-workspace-trigger-text leading-normal">{environmentLabel}</span>
          <ChevronsUpDown aria-hidden="true" className="console-workspace-chevron" />
        </Combobox.Trigger>
        <WorkspacePickerContent popupRef={environmentPopup} kind="environments" searchLabel="環境を検索" label={`${environmentProject.name}の環境`}
          emptyMessage={environments.length ? "該当する環境はありません。" : "登録済みの環境はありません。"}
          createLabel={canManage ? "環境を追加" : undefined} finalFocus={() => !createIntent && !editTarget && panel?.kind !== "projects"}
          onCreate={() => openCreate({ kind: "environment", organizationName, projectName: environmentProject.name }, environmentProject.id)}>
          <Combobox.Collection>
            {(environment: Environment) => (
              <Combobox.Row key={environment.issuer} className="console-workspace-row">
                <Combobox.Item value={environment} className="console-workspace-option flex w-full min-w-0 items-center gap-2 text-sm!" title={environment.issuer}>
                  <EnvironmentIcon kind={environment.kind} />
                  <span className="console-workspace-option-name">
                    {environment.name}
                    {(environmentNames.get(normalizedName(environment.name)) ?? 0) > 1
                      && <small>{new URL(environment.issuer).host}</small>}
                    <span className="sr-only"> {environmentKindLabels[environment.kind ?? "unknown"]}</span>
                  </span>
                  <Combobox.ItemIndicator className="absolute right-2"><Check size={16} aria-hidden="true" /></Combobox.ItemIndicator>
                </Combobox.Item>
                {canManage && !managedProjects && <WorkspaceRowActions popupRef={environmentPopup} onEdit={openEdit}
                  target={{ type: "environment", issuer: environment.issuer, name: environment.name }} />}
              </Combobox.Row>
            )}
          </Combobox.Collection>
        </WorkspacePickerContent>
      </Combobox.Root>
      {editTarget && <WorkspaceEditDialog target={editTarget} returnFocus={() => dialogReturnFocus.current ?? false}
        onClose={() => setEditTarget(null)} onSaved={() => setEditTarget(null)} />}
      {managedProjects ? createIntent && <ManagedCreateDialog workspace={directory}
        target={createIntent.target} returnFocus={() => dialogReturnFocus.current ?? false}
        onClose={() => setCreateIntent(null)} /> : <WorkspaceCreateDialog target={createIntent?.target ?? null}
        returnFocus={() => dialogReturnFocus.current ?? false}
        onClose={() => setCreateIntent(null)} onCreated={created} />}
    </div>
  );
}
