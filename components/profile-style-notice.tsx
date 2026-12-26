"use client";

import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useSessionPlayerId } from "@/hooks/use-session-player-id";
import { useProMembershipStatus } from "@/components/pro-access";

const ProfileStyleRelease = dynamic(
  () => import("@/components/profile-style-release")
);

export function ProfileStyleNotice() {
  const membership = useProMembershipStatus();
  const pathname = usePathname();
  return membership === true && pathname === "/" ? <MemberNotice /> : null;
}

function MemberNotice() {
  const playerId = useSessionPlayerId();
  return playerId ? (
    <ProfileStyleRelease key={playerId} playerId={playerId} />
  ) : null;
}
