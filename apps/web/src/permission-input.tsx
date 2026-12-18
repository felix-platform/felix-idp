import { FormTextInput } from "./form-text-input";
import { permissionPattern } from "../../api/src/domain/organization-membership";

export function readPermissions(raw: string) {
  const permissions = [...new Set(raw.trim().split(/[,、\s]+/).filter(Boolean))];
  return permissions.length <= 32 && permissions.every(item => permissionPattern.test(item)) ? permissions : null;
}

export function PermissionInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <div className="grid gap-1">
    <FormTextInput label="権限" value={value} onChange={onChange} maxLength={2079} placeholder="orders:read, orders:write" />
    <p className="text-xs text-(--color-text-secondary)">英小文字で始まる権限名をカンマで区切って入力します。最大32件です。</p>
    {!readPermissions(value) && <p role="alert" className="text-sm">各権限は64文字以内で、英小文字・数字・ピリオド・コロン・ハイフン・下線が使えます。</p>}
  </div>;
}
