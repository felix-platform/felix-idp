import { Avatar } from "@astryxdesign/core/Avatar";
type AvatarProps = {
  avatarUrl?: string | null;
  label: string;
  size?: 24 | 32 | 40 | 60;
};

export function AccountAvatar({ avatarUrl, label, size = 32 }: AvatarProps) {
  const src = avatarUrl?.startsWith("data:image/webp;base64,") ? avatarUrl : undefined;
  return <Avatar aria-hidden="true" alt="" name={label} src={src} size={size} tooltip={false} />;
}
