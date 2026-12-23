"use client";

import { Avatar } from "@/components/ui";
import { LoginFrame, type Props } from "@/components/login-frame-art";
export {
  LoginFrame,
  equippedFrame,
  type FrameDay,
  type FrameStyle
} from "@/components/login-frame-art";

export function FramedAvatar({
  day,
  style,
  pseudo,
  avatar,
  still
}: Props & {
  pseudo: string;
  avatar?: string | null;
}) {
  return (
    <span className="yk-framed-avatar">
      <Avatar name={pseudo} image={avatar ?? undefined} size={120} />
      <LoginFrame day={day} style={style} still={still} />
    </span>
  );
}
