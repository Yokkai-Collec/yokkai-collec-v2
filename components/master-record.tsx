"use client";
import { useFormatter, useTranslations } from "next-intl";
import type { BinderPrestige } from "@/lib/ui/binder-prestige";

export function MasterRecord({
  state,
  compact = false
}: {
  state: BinderPrestige;
  compact?: boolean;
}) {
  const t = useTranslations("collectionUi.prestige");
  const format = useFormatter();
  const rank = state.worldRank;
  if (!rank) return null;
  const podium =
    rank <= 3 ? (["gold", "silver", "bronze"] as const)[rank - 1] : undefined;
  const label = t("world", { rank: String(rank).padStart(3, "0") });
  if (compact)
    return (
      <strong className="yk-world-rank" data-podium={podium}>
        {podium && <span aria-hidden="true">◆ </span>}
        {label}
      </strong>
    );
  return (
    <div className="yk-master-record">
      <MasterRecord state={state} compact />
      {podium && <strong>{t(podium)}</strong>}
      {state.masteredAt && (
        <time dateTime={state.masteredAt}>
          {t("completed", {
            date: format.dateTime(new Date(state.masteredAt), {
              year: "numeric",
              month: "long",
              day: "numeric",
              timeZone: "UTC"
            })
          })}
        </time>
      )}
      {!!state.players && !!state.masters && (
        <span>
          {t("share", {
            percent: format.number(state.masters / state.players, {
              style: "percent",
              maximumSignificantDigits: 2
            })
          })}
        </span>
      )}
    </div>
  );
}
