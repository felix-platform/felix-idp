import { Badge, type BadgeVariant } from "@astryxdesign/core/Badge";

const variants = {
  有効: "success",
  無効: "error",
  発行済み: "success",
  許可済み: "success",
  未許可: "neutral",
  利用中: "success",
  既存のSMTP設定で利用中: "success",
  設定済み: "info",
  接続設定済み: "success",
  未設定: "neutral",
} satisfies Record<string, BadgeVariant>;

export type StatusLabel = keyof typeof variants;

export function StatusBadge({ label }: { label: StatusLabel }) {
  return <Badge className="px-2" variant={variants[label]} label={label} />;
}
