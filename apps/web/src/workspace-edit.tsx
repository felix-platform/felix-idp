import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { ActionDialog } from "./action-dialog";
import { FormTextInput } from "./form-text-input";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type FormEvent } from "react";
import { AdminError, api } from "./admin-api";
import { workspaceKey } from "./workspace-create";

export type { EnvironmentKind } from "./workspace-create";
export type WorkspaceEditTarget =
  | { type: "organization" | "project"; id: string; name: string }
  | { type: "environment"; name: string; issuer: string };

const fieldLabels = { organization: "組織名", project: "プロジェクト名", environment: "環境名" };
export const editLabels = { organization: "組織", project: "プロジェクト", environment: "環境" };

export function WorkspaceEditDialog({ target, onClose, onSaved, returnFocus }: {
  target: WorkspaceEditTarget;
  onClose: () => void;
  onSaved: (label: string) => void;
  returnFocus: () => HTMLElement | false;
}) {
  const query = useQueryClient();
  const nameInput = useRef<HTMLInputElement>(null);
  const [dirty, setDirty] = useState(false);
  const label = editLabels[target.type];
  const title = target.type === "organization" ? "チームの詳細を編集" : `${label}名を変更`;
  const change = useMutation({
    mutationFn: (values: FormData) => {
      const fields = { name: String(values.get("name") ?? "").trim() };
      if (target.type === "environment") {
        return api("/workspace/environments", "PATCH", { originalIssuer: target.issuer, ...fields });
      }
      const path = target.type === "organization" ? "organizations" : "projects";
      return api(`/workspace/${path}/${encodeURIComponent(target.id)}`, "PATCH", fields);
    },
    async onSuccess() {
      await Promise.all([
        query.invalidateQueries({ queryKey: workspaceKey }),
        query.invalidateQueries({ queryKey: ["admin-audit"] }),
      ]);
      onSaved(label);
    },
    onError(error) {
      if (!(error instanceof AdminError)) return;
      if (error.status === 401) void query.invalidateQueries({ queryKey: ["admin-session"] });
      if (error.status === 404) void query.invalidateQueries({ queryKey: workspaceKey });
    },
  });

  const targetMissing = change.error instanceof AdminError && change.error.status === 404;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (dirty && !change.isPending && !targetMissing) change.mutate(new FormData(event.currentTarget));
  }

  return <ActionDialog
    open={true}
    title={title}
    width={440}
    onClose={() => {
      if (!change.isPending) onClose();
    }}
    showClose={!change.isPending}
    firstField={nameInput}
    returnTo={returnFocus}
  >
    <form
      onSubmit={submit}
      onChange={(event) => setDirty(nameInput.current?.value.trim() !== target.name)}
      aria-busy={change.isPending}
      className="grid min-w-0 gap-5"
    >
      <fieldset disabled={change.isPending} className="grid min-w-0 gap-4">
        <FormTextInput
          label={fieldLabels[target.type]}
          ref={nameInput}
          htmlName="name"
          initialValue={target.name}
          required
          maxLength={100}
          autoComplete="off"
        />
      </fieldset>
      {change.error && (
        <Banner
          status="error"
          role="alert"
          title={
            targetMissing
              ? "編集対象が見つかりません。この画面を閉じて、一覧から選び直してください。"
              : change.error.message
          }
        />
      )}
      <div className="idp-dialog-actions">
        <Button
          type="button"
          variant="secondary"
          onClick={onClose}
          isDisabled={change.isPending}
          label="キャンセル"
        />
        <Button
          type="submit"
          isDisabled={!dirty || change.isPending || targetMissing}
          variant="primary"
          label={change.isPending ? "保存中…" : "保存する"}
        />
      </div>
    </form>
  </ActionDialog>;
}
