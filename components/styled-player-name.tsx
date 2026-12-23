import Image from "next/image";
import { useTranslations } from "next-intl";
import type { CSSProperties } from "react";
import {
  DEFAULT_PROFILE_STYLE,
  normalizeProfileStyle,
  nameStyleVariables,
  type ProfileStyle
} from "@/lib/ui/profile-style";
import { DecorativeBadge } from "@/components/decorative-badge";

import { MemberStar } from "@/components/loyalty";
export type PlayerCosmetics = {
  legacy?: string[];
  proBadgeOverride?: boolean;
  proBadgeMonth?: number | null;
  proStreak?: number;
  proMonths?: number;
  active: boolean;
  style: Partial<ProfileStyle>;
  titleId?: string;
};
export function ProBadge() {
  return (
    <span
      className="yk-profile-pro-badge"
      role="img"
      aria-label="Yokkai Pro"
      title="Yokkai Pro"
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          className="yk-profile-pro-badge-seal"
          d="M12 1.5 14.3 3.4 17.3 2.9 18.4 5.7 21.1 7 20.5 10 22.5 12 20.5 14 21.1 17 18.4 18.3 17.3 21.1 14.3 20.6 12 22.5 9.7 20.6 6.7 21.1 5.6 18.3 2.9 17 3.5 14 1.5 12 3.5 10 2.9 7 5.6 5.7 6.7 2.9 9.7 3.4Z"
        />
        <path
          className="yk-profile-pro-badge-star"
          d="m12 5.8 1.92 3.89 4.29.62-3.1 3.03.73 4.27L12 15.59l-3.84 2.02.73-4.27-3.1-3.03 4.29-.62Z"
        />
      </svg>
    </span>
  );
}
const OFFICIAL_ACCOUNT_ID = "6ae0e386-ebe4-4b9c-9cd1-2b820696233f";

function OfficialAccountBadge() {
  const t = useTranslations("profileUi");
  const label = t("officialAccount");
  return (
    <Image
      className="yk-official-account-badge"
      src="/push-icon-192.png"
      alt={label}
      title={label}
      width={192}
      height={192}
      unoptimized
    />
  );
}

export function PlayerProBadge({
  name,
  cosmetics
}: {
  name: string;
  cosmetics?: PlayerCosmetics;
}) {
  if (!cosmetics?.active) return null;
  return (
    <MemberStar
      badgeMonth={cosmetics.proBadgeMonth}
      badgeOverride={cosmetics.proBadgeOverride}
      streak={cosmetics.proStreak ?? 0}
      name={name}
      age={cosmetics.proMonths ?? 0}
    >
      {cosmetics.proMonths == null && cosmetics.proBadgeMonth == null ? (
        <ProBadge />
      ) : null}
    </MemberStar>
  );
}

export function StyledPlayerName({
  name,
  playerId,
  cosmetics,
  proBadgeOnly = false,
  fallbackLabel
}: {
  name: string;
  playerId?: string | null;
  cosmetics?: PlayerCosmetics;
  proBadgeOnly?: boolean;
  fallbackLabel?: string;
}) {
  const official = !proBadgeOnly && playerId === OFFICIAL_ACCOUNT_ID;
  const label = fallbackLabel ?? name;
  const golden = cosmetics?.legacy?.includes("gilded");
  if (!cosmetics?.active) {
    if (golden)
      return (
        <span className="yk-styled-player-name">
          <span className="legacy-gold">{label}</span>
          {official && <OfficialAccountBadge />}
        </span>
      );
    if (!official) return <>{label}</>;
    return (
      <span className="yk-styled-player-name">
        <span className="yk-style-name">{label}</span>
        <OfficialAccountBadge />
      </span>
    );
  }
  const style = normalizeProfileStyle({
    ...DEFAULT_PROFILE_STYLE,
    ...cosmetics.style
  });
  return (
    <span className="yk-styled-player-name">
      <span
        className={golden ? "yk-style-name legacy-gold" : "yk-style-name"}
        data-name-font={style.font === "gothic" ? style.font : undefined}
        data-name-effect={golden ? undefined : style.effect}
        style={nameStyleVariables(style) as CSSProperties}
      >
        {label}
      </span>
      {official && <OfficialAccountBadge />}
      <PlayerProBadge name={name} cosmetics={cosmetics} />
      {!proBadgeOnly &&
        style.badges.map(badge => (
          <DecorativeBadge key={badge} badge={badge} />
        ))}
    </span>
  );
}
