import { Heading } from "@astryxdesign/core/Heading";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { CheckboxInput } from "@astryxdesign/core/CheckboxInput";
import { RadioList, RadioListItem } from "@astryxdesign/core/RadioList";
import { Selector } from "@astryxdesign/core/Selector";
import { useMutation } from "@tanstack/react-query";
import { useRef, useState, type FormEvent, type RefObject } from "react";
import { ActionDialog } from "./action-dialog";
import { api, environmentHref } from "./admin-api";
import type { Project, Workspace } from "./admin-workspace";
import { FormTextInput } from "./form-text-input";
import { EnvironmentKindField, type WorkspaceCreateTarget } from "./workspace-create";

type Props = {
  workspace: Workspace;
  target: WorkspaceCreateTarget;
  onClose: () => void;
  returnFocus: RefObject<HTMLElement | null> | (() => HTMLElement | false);
};

function TransferSummary({ source, issuers, name }: { source: Project; issuers: string[]; name: string }) {
  const moved = source.environments.filter(env => issuers.includes(env.issuer));
  return <div className="grid min-w-0 gap-3 text-sm [overflow-wrap:anywhere]">
    <p>「{source.name}」から「{name}」に次の環境を移動します。ユーザー、アプリ、Issuer、認証情報は維持されます。</p>
    {(["nonproduction", "production"] as const).map(kind => {
      const items = moved.filter(env => env.kind === kind);
      return items.length > 0 && <div className="grid gap-1" key={kind}>
        <Heading level={3} className="font-medium">{kind === "production" ? "本番環境" : "非本番環境"}</Heading>
        {items.map(item => <span key={item.issuer} className="text-(--color-text-secondary)">{item.name}</span>)}
      </div>;
    })}
  </div>;
}

export function ManagedCreateDialog({ workspace, target, onClose, returnFocus }: Props) {
  const firstInput = useRef<HTMLInputElement>(null);
  const project = target.kind === "project";
  const projects = workspace.organizations[0].projects;
  const sources = projects.filter(entry => entry.environments.length > 1);
  const active = projects.find(item => item.name === (project ? workspace.currentEnvironment.projectName : target.projectName));
  const [sourceId, setSourceId] = useState(active?.id);
  const source = sources.find(item => item.id === sourceId) ?? sources[0];
  const [issuers, setIssuers] = useState<string[]>([]);
  const [mode, setMode] = useState("new");
  const [production, setProduction] = useState(true);
  const [name, setName] = useState("");
  const [review, setReview] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const transfer = project && mode === "transfer";
  const title = review ? "環境の移動を確認" : project ? "プロジェクトを作成" : "環境を作成";

  const save = useMutation({
    async mutationFn(values: FormData) {
      if (!project) {
        const result = await api<{ environment: { issuer: string } }>("/workspace/environments", "POST", {
          environmentName: name.trim(), projectId: active?.id, kind: values.get("kind"),
        });
        return result.environment.issuer;
      }
      const result = await api<{ project: Project }>("/workspace/projects", "POST", {
        projectName: name.trim(),
        ...(transfer ? { transfer: { sourceProjectId: source.id, issuers, confirmed } } : { production }),
      });
      return result.project.environments[0].issuer;
    },
    onSuccess(issuer) {
      window.location.assign(environmentHref(issuer, workspace.defaultIssuer));
    },
  });
  const busy = save.isPending || save.isSuccess;
  const invalid = !name.trim() || (transfer && (!source || !issuers.length || issuers.length >= source.environments.length
    || (review && !confirmed)));

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (invalid || busy) return;
    if (transfer && !review) {
      setReview(true);
      return;
    }
    save.mutate(new FormData(event.currentTarget));
  }

  return <ActionDialog open title={title} width={464} firstField={firstInput} returnTo={returnFocus}
    onClose={() => { if (!busy) onClose(); }} showClose={!busy}
    description={review ? undefined : project ? "チーム「" + target.organizationName + "」に追加します。"
      : "「" + target.projectName + "」に独立した環境を追加します。"}>
    <form onSubmit={submit} aria-busy={busy} className="grid min-w-0 gap-5">
      <fieldset disabled={busy} className="grid min-w-0 gap-4">
        {review ? <>
          <TransferSummary name={name} source={source} issuers={issuers} />
          <CheckboxInput value={confirmed} onChange={setConfirmed}
            label="移動後は元のプロジェクトに戻せないことを確認しました" />
        </> : <>
          <FormTextInput label={project ? "プロジェクト名" : "環境名"} ref={firstInput} htmlName="name"
            value={name} onChange={setName} autoComplete="off" maxLength={100} required />
          {!project && <EnvironmentKindField />}
          {project && sources.length > 0 && <RadioList label="環境の追加方法" htmlName="mode" value={mode} onChange={setMode}>
            <RadioListItem value="new" label="新しく作成" />
            <RadioListItem value="transfer" label="ほかのプロジェクトから移動" />
          </RadioList>}
          {project && !transfer && <div className="grid gap-3 rounded-lg border border-(--color-border) p-4">
            <CheckboxInput label="Staging（必須）" value isReadOnly />
            <CheckboxInput label="Production" value={production} onChange={setProduction} />
          </div>}
          {transfer && source && <>
            <Selector label="移動元のプロジェクト" value={source.id}
              options={sources.map(item => ({ value: item.id, label: item.name }))}
              onChange={id => { setSourceId(id); setIssuers([]); }} />
            <div className="grid min-w-0 gap-3 rounded-lg border border-(--color-border) p-4">
              <p className="text-sm text-(--color-text-secondary)">移動元には環境を1つ以上残してください。</p>
              {source.environments.map(env => <CheckboxInput key={env.issuer} label={env.name}
                value={issuers.includes(env.issuer)}
                isDisabled={!issuers.includes(env.issuer) && issuers.length >= source.environments.length - 1}
                onChange={chosen => setIssuers(items => chosen ? [...items, env.issuer] : items.filter(v => v !== env.issuer))} />)}
            </div>
          </>}
        </>}
      </fieldset>
      {save.error && <Banner status="error" role="alert" title={save.error.message} />}
      <div className="idp-dialog-actions">
        <Button type="button" variant="secondary" label={review ? "戻る" : "キャンセル"} isDisabled={busy}
          onClick={() => { if (review) { setConfirmed(false); setReview(false); save.reset(); } else onClose(); }} />
        <Button type="submit" variant="primary" isDisabled={busy || invalid}
          label={busy ? "作成中…" : review ? "作成して移動" : transfer ? "移動内容を確認" : title} />
      </div>
    </form>
  </ActionDialog>;
}
