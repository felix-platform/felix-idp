import { ListError } from "./list-controls";
import { Code } from "@astryxdesign/core/Code";
import { Banner } from "@astryxdesign/core/Banner";
import { Heading } from "@astryxdesign/core/Heading";
import { LoadingRows } from "./loading";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ActionDialog } from "./action-dialog";
import { environmentApi } from "./admin-api";
import { useWorkspace } from "./admin-workspace";

type Credential = { id: string; name: string; suffix: string; createdAt: string };
const date = new Intl.DateTimeFormat("ja-JP", { dateStyle: "medium" });

export function PreviousEnvironmentCredentials() {
  const workspace = useWorkspace();
  const issuer = workspace.data?.currentIssuer;
  const query = useQueryClient();
  const queryKey = ["previous-environment-credentials", issuer];
  const credentials = useQuery({
    queryKey, queryFn: () => environmentApi<Credential[]>("/api-keys"), enabled: Boolean(issuer), retry: false,
  });
  const [selected, setSelected] = useState<Credential | null>(null);
  const revoke = useMutation({
    mutationFn: (id: string) => environmentApi(`/api-keys/${encodeURIComponent(id)}`, "DELETE"),
    onSuccess() {
      void query.invalidateQueries({ queryKey });
      setSelected(null);
    },
  });
  function close() {
    if (!revoke.isPending) setSelected(null);
  }

  if (credentials.isLoading) return <LoadingRows count={1} />;
  if (!credentials.data?.length && !credentials.isError) return null;
  return <Card padding={5} className="border border-(--color-border) bg-(--color-background-surface) text-(--color-text-primary)">
    <section aria-labelledby="previous-credentials-heading" className="space-y-3">
      <Heading level={2} id="previous-credentials-heading" className="text-base font-semibold">旧認証情報</Heading>
      {credentials.error && <ListError query={credentials} title="旧認証情報を読み込めませんでした。" />}
      {!!credentials.data?.length && <ul className="divide-y divide-(--color-border) border-t border-(--color-border)">
        {credentials.data.map(credential => <li key={credential.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0 space-y-1">
            <p className="wrap-anywhere font-medium">{credential.name}</p>
            <p className="flex flex-wrap items-center gap-2 text-sm text-(--color-text-secondary)">
              <Code>aqk_…{credential.suffix}</Code>
              <time dateTime={credential.createdAt}>{date.format(new Date(credential.createdAt))}</time>
            </p>
          </div>
          <Button size="sm" label="失効する" aria-label={`${credential.name}を失効する`} variant="secondary"
            onClick={() => { revoke.reset(); setSelected(credential); }} />
        </li>)}
      </ul>}
    </section>
    <ActionDialog open={Boolean(selected)} width={480} onClose={close} showClose={!revoke.isPending} title="旧認証情報を失効">
      <div className="space-y-3 px-6">
        <p className="wrap-anywhere text-sm">「{selected?.name}」を使うAPIリクエストは、失効後に認証エラーになります。</p>
        {revoke.error && <Banner status="error" role="alert" title={revoke.error.message} />}
      </div>
      <div className="idp-dialog-actions">
        <Button type="button" variant="secondary" label="キャンセル" onClick={close} isDisabled={revoke.isPending} />
        <Button type="button" variant="primary" label="失効する" onClick={() => selected && revoke.mutate(selected.id)}
          isDisabled={revoke.isPending} />
      </div>
    </ActionDialog>
  </Card>;
}
