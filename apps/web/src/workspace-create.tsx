import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { ActionDialog } from "./action-dialog";
import { FormTextInput } from "./form-text-input";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type FormEvent, type RefObject } from "react";
import { api } from "./admin-api";

export const workspaceKey = ["admin-settings", "workspace"];

export type WorkspaceCreateTarget =
  | { kind: "project"; organizationName: string }
  | { kind: "environment"; organizationName: string; projectName: string };

export type EnvironmentKind = "production" | "nonproduction";

export type WorkspaceCreateResult =
  | { kind: "project"; organizationName: string; projectId: string; projectName: string }
  | {
    kind: "environment";
    organizationName: string;
    projectName: string;
    environmentName: string;
    issuer: string;
  };

type WorkspaceCreateDialogProps = {
  target: WorkspaceCreateTarget | null;
  onClose: () => void;
  onCreated: (item: WorkspaceCreateResult) => void;
  returnFocus?: RefObject<HTMLElement | null> | (() => HTMLElement | false | null);
};

export function EnvironmentKindField() {
  const [value, setValue] = useState<string>("nonproduction");
  const options = [
    { value: "nonproduction", label: "非本番環境" },
    { value: "production", label: "本番環境" },
  ];
  return <RadioList label="環境の種類" htmlName="kind" value={value} onChange={setValue}
    orientation="horizontal" controlClassName="flex-wrap gap-2">
    {options.map(option => <RadioListItem key={option.value} {...option} />)}
  </RadioList>;
}

function fieldText(values: FormData, field: string) {
  return String(values.get(field) ?? "").trim();
}

async function createWorkspaceItem(target: WorkspaceCreateTarget, values: FormData): Promise<WorkspaceCreateResult> {
  const { kind, organizationName } = target;
  const name = fieldText(values, "name");
  if (kind === "project") {
    const { project } = await api<{ project: { id: string; name: string } }>("/workspace/projects", "POST", {
      organizationName, projectName: name,
    });
    return { kind, organizationName, projectId: project.id, projectName: project.name };
  }

  const projectName = target.projectName;
  const issuer = fieldText(values, "issuer");
  const environmentKind = values.get("kind") || undefined;
  await api("/workspace/environments", "POST", {
    organizationName, projectName, environmentName: name, issuer, kind: environmentKind, createOnly: true,
  });
  return { kind, organizationName, projectName, environmentName: name, issuer: new URL(issuer).origin };
}

export function WorkspaceCreateDialog({ target, onClose, onCreated, returnFocus }: WorkspaceCreateDialogProps) {
  const query = useQueryClient();
  const firstInput = useRef<HTMLInputElement>(null);
  const lastTarget = useRef<WorkspaceCreateTarget | null>(null);
  const save = useMutation({
    mutationFn: ({ target, values }: { target: WorkspaceCreateTarget; values: FormData }) => createWorkspaceItem(target, values),
    async onSuccess(item) {
      await Promise.all([
        query.invalidateQueries({ queryKey: workspaceKey }),
        query.invalidateQueries({ queryKey: ["admin-audit"] }),
      ]);
      onCreated(item);
    },
  });

  useEffect(() => {
    if (target) lastTarget.current = target;
  }, [target]);

  function close() {
    if (save.isPending) return;
    save.reset();
    onClose();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (target && !save.isPending) save.mutate({ target, values: new FormData(event.currentTarget) });
  }

  const displayedTarget = target ?? lastTarget.current;
  const project = displayedTarget?.kind === "project";
  const title = project ? "プロジェクトを作成" : "環境を作成";

  return (
    <ActionDialog
      open={target !== null}
      title={title}
      width={440}
      onClose={close}
      showClose={!save.isPending}
      firstField={firstInput}
      returnTo={returnFocus}
      description={
        displayedTarget?.kind === "project"
          ? `運営組織「${displayedTarget.organizationName}」に追加します。`
          : displayedTarget && `「${displayedTarget.projectName}」に配備済みのIdPを登録します。`
      }
    >
      <form onSubmit={submit} aria-busy={save.isPending} className="grid min-w-0 gap-5">
        <fieldset disabled={save.isPending} className="grid min-w-0 gap-4">
          <FormTextInput
            label={project ? "プロジェクト名" : "環境名"}
            ref={firstInput}
            htmlName="name"
            required
            maxLength={100}
            autoComplete="off"
          />
          {!project && (
            <>
              <EnvironmentKindField />
              <FormTextInput
                label="配備済みIdPのURL"
                type="url"
                htmlName="issuer"
                required
                maxLength={320}
                autoComplete="url"
                hasSpellCheck={false}
                placeholder="https://idp.example.com"
              />
            </>
          )}
        </fieldset>
        {save.error && <Banner status="error" role="alert" title={save.error.message} />}
        <div className="idp-dialog-actions">
          <Button type="button" variant="secondary" onClick={close} isDisabled={save.isPending} label="キャンセル" />
          <Button
            type="submit"
            isDisabled={save.isPending}
            variant="primary"
            label={save.isPending ? "作成中…" : title}
          />
        </div>
      </form>
    </ActionDialog>
  );
}
