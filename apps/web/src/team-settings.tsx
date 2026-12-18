import { useToast } from "@astryxdesign/core/Toast";
import { Banner } from "@astryxdesign/core/Banner";
import { Heading } from "@astryxdesign/core/Heading";
import { IconButton } from "@astryxdesign/core/IconButton";
import { AccountAvatar } from "./account-avatar";
import { Button } from "@astryxdesign/core/Button";
import { ActionDialog } from "./action-dialog";
import { FormTextInput } from "./form-text-input";
import { Drawer, DrawerHeader } from "@astryxdesign/core/Drawer";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, CircleUserRound, Download, LockKeyhole, Menu, Pencil, ScrollText, Settings, Users } from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { api } from "./admin-api";
import { DashboardLoginSettings } from "./admin-settings";
import type { TeamSection } from "./admin-search";
import { teamMembersKey, teamRoleLabels, type MembersPage, type TeamIdentity } from "./admin-team";
import "./team-settings.css";

export const teamPages = {
  profile: { label: "プロフィール", icon: CircleUserRound },
  "team-settings": { label: "チーム設定", icon: Settings },
  members: { label: "メンバー", icon: Users },
  "team-activity": { label: "アクティビティログ", icon: ScrollText },
  "team-exports": { label: "エクスポート", icon: Download },
  "team-authentication": { label: "認証", icon: LockKeyhole },
} as const;
const groups = [
  { title: "アカウント", pages: ["profile"] },
  { title: "チーム", pages: ["team-settings", "members", "team-activity", "team-authentication"] },
] as const;

function DashboardLink() {
  return <Link to="/" search={{}} aria-label="Felix IdP に戻る" className="team-back">
    <ArrowLeft size={16} aria-hidden="true" />Felix IdP に戻る
  </Link>;
}

function TeamNavigation({ section, onNavigate }: { section: TeamSection; onNavigate?: () => void }) {
  return <nav aria-label="チーム設定ナビゲーション" className="team-settings-nav">
    {groups.map(({ title, pages }) => <div key={title}>
      <p>{title}</p>
      {pages.map(page => {
        const { label, icon: Icon } = teamPages[page];
        return <Link key={page} to="/" search={{ section: page }} onClick={onNavigate}
          aria-current={section === page ? "page" : undefined} className="console-nav-link">
          <Icon aria-hidden="true" size={16} strokeWidth={1.6} />{label}
        </Link>;
      })}
    </div>)}
  </nav>;
}

export function TeamSettingsLayout({ section, children }: { section: TeamSection; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <div className="team-settings-shell">
    <a className="console-skip-link" href="#team-content">メインコンテンツへ</a>
    <aside className="team-settings-sidebar"><DashboardLink /><TeamNavigation section={section} /></aside>
    <header className="team-settings-mobile">
      <>
        <IconButton variant="ghost" size="sm" type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}  label="チーム設定メニューを開く" icon={<Menu size={18} />} />
        <Drawer
          side="start"
          isOpen={open}
          inert={!open}
          onOpenChange={setOpen}
          label="チーム設定"
          width="min(280px, 85vw)"
          className="team-settings-sheet"
        >
          <DrawerHeader title="チーム設定" onOpenChange={setOpen} />
          <DashboardLink />
          <TeamNavigation section={section} onNavigate={() => setOpen(false)} />
        </Drawer>
      </>
      <DashboardLink />
    </header>
    <main id="team-content" tabIndex={-1} className="team-settings-main">
      <div className="team-settings-content">{children}</div>
    </main>
  </div>;
}

export function TeamProfile({ viewer }: { viewer: TeamIdentity }) {
  const query = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const displayName = draft?.trim() ?? "";
  const toast = useToast();
  const save = useMutation({
    mutationFn: (name: string) => api("/team/profile", "PATCH", { displayName: name || null }),
    async onSuccess() {
      toast({ body: "プロフィールを保存しました。" });
      await Promise.all([["admin-session"], teamMembersKey, ["admin-audit"]].map(queryKey => query.invalidateQueries({ queryKey })));
      setDraft(null);
    },
  });
  function submit(event: FormEvent) {
    event.preventDefault();
    if (!save.isPending && displayName !== (viewer.displayName ?? "")) save.mutate(displayName);
  }
  function close() {
    if (!save.isPending) setDraft(null);
  }
  const rows = [
    { label: "表示名", value: <span className="flex items-center gap-2.5">
      <AccountAvatar label={viewer.displayName || viewer.email} avatarUrl={viewer.avatarUrl} />
      {viewer.displayName || "未設定"}
    </span>, canEdit: true },
    { label: "メールアドレス", value: viewer.email },
    { label: "権限", value: teamRoleLabels[viewer.role] },
  ];
  return <section aria-labelledby="team-profile-title">
    <div className="console-page-header"><Heading level={1} id="team-profile-title">プロフィール</Heading></div>
    <section aria-labelledby="profile-details-title" className="space-y-3">
      <Heading level={2} id="profile-details-title" className="text-base font-semibold">基本情報</Heading>
      <dl className="divide-y divide-(--color-border) rounded-xl border border-(--color-border) bg-(--color-background-surface)">
        {rows.map(({ label, value, canEdit }) => <div key={label}
          className="grid items-center gap-2 px-4 py-4 text-sm sm:grid-cols-[minmax(9rem,1fr)_minmax(0,2fr)] sm:px-5">
          <dt className="font-medium text-(--color-text-secondary)">{label}</dt>
          <dd className="flex min-w-0 flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 wrap-anywhere">{value}</span>
            {canEdit && <Button ref={trigger} type="button" size="sm" variant="secondary"
              aria-haspopup="dialog" aria-label="表示名を編集"
              icon={<Pencil aria-hidden="true" size={14} />} label="編集"
              onClick={() => { save.reset(); setDraft(viewer.displayName ?? ""); }} />}
          </dd>
        </div>)}
      </dl>
    </section>
    <ActionDialog open={draft !== null} title="表示名を編集" width={440}
      onClose={close} showClose={!save.isPending} returnTo={trigger}
      firstField={() => form.current?.querySelector<HTMLInputElement>('input[name="displayName"]') ?? null}>
      <form ref={form} onSubmit={submit}>
        <div className="space-y-3 px-6">
          <FormTextInput label="表示名" htmlName="displayName" value={draft ?? ""} maxLength={100}
            isDisabled={save.isPending} onChange={(value) => { setDraft(value); save.reset(); }} />
          {save.isError && <Banner status="error" role="alert" title={save.error.message} />}
        </div>
        <div className="idp-dialog-actions">
          <Button type="button" variant="secondary" onClick={close} isDisabled={save.isPending} label="キャンセル" />
          <Button type="submit" variant="primary" isDisabled={save.isPending || displayName === (viewer.displayName ?? "")} label="保存する" />
        </div>
      </form>
    </ActionDialog>
  </section>;
}

export function TeamAuthentication({ canManage }: { canManage: boolean }) {
  return <section aria-labelledby="team-auth-title" className="mx-auto w-full max-w-4xl space-y-7">
    <div className="console-page-header"><div>
      <Heading level={1} id="team-auth-title">管理画面の認証</Heading>
      <p>{canManage ? "管理画面へのログイン方式とアクセスを許可する接続元を設定します。" : "管理画面へのログイン方式を確認できます。"}</p>
    </div></div>
    <DashboardLoginSettings canManage={canManage} />
  </section>;
}

function csvCell(value: string) {
  // Escape spreadsheet formula prefixes as well as CSV delimiters.
  const safe = /^\s*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return '"' + safe.replaceAll('"', '""') + '"';
}

export function TeamExport() {
  const download = useMutation({
    async mutationFn() {
      const rows = new Map<string, string[]>();
      for (let page = 1; ; page++) {
        const data = await api<MembersPage>(`/team/members?page=${page}`);
        for (const member of data.members) {
          rows.set(member.id, [member.displayName ?? "", member.email, teamRoleLabels[member.role], member.disabledAt ? "無効" : "有効", member.lastActiveAt ?? ""]);
        }
        if (!data.hasMore) break;
      }
      const csv = [["表示名", "メールアドレス", "ロール", "状態", "最終アクティブ"], ...rows.values()]
        .map(row => row.map(csvCell).join(",")).join("\r\n");
      const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "team-members.csv";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  });
  return <section aria-labelledby="team-export-title"><div className="console-page-header"><Heading level={1} id="team-export-title">エクスポート</Heading></div>
    <div className="team-settings-panel flex flex-wrap items-center justify-between gap-4">
      <div><Heading level={2} className="font-semibold">チームメンバー</Heading><p className="mt-1 text-sm text-(--color-text-secondary)">管理画面のメンバー一覧をCSV形式で保存します。</p></div>
      <Button
        variant="secondary"
        isDisabled={download.isPending}
        onClick={() => download.mutate()}
        icon={<Download aria-hidden="true" size={16} />}
        label="CSVをダウンロード"
      />
      {download.error && <Banner status="error" role="alert" title={download.error.message} />}
    </div>
  </section>;
}
