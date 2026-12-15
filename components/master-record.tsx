"use client";
import { useFormatter, useTranslations } from "next-intl";
import type { BinderPrestige, PrestigeStage } from "@/lib/ui/binder-prestige";

export function MasterRecord({
  state,
  stage = 3,
  banner = false,
  compact = false,
  onRanking
}: {
  state: BinderPrestige;
  stage?: PrestigeStage;
  onRanking?: (stage: PrestigeStage) => void;
  banner?: boolean;
  compact?: boolean;
}) {
  const t = useTranslations("collectionUi.prestige");
  const format = useFormatter();
  const record =
    stage === 3
      ? { rank: state.worldRank, at: state.masteredAt, reached: state.masters }
      : state.records?.[stage];
  const rank = record?.rank;
  if (!rank) return null;
  const number = String(rank).padStart(3, "0");
  const date =
    record.at &&
    format.dateTime(new Date(record.at), {
      year: "numeric",
      month: compact ? "short" : "long",
      day: "numeric",
      timeZone: "UTC"
    });
  const percent =
    state.players && record.reached
      ? format.number(record.reached / state.players, {
          style: "percent",
          maximumSignificantDigits: 2
        })
      : null;
  const share =
    percent && t("stageShare", { percent, rank: t("rank" + stage) });
  const boardButton = {
    type: "button" as const,
    className: "yk-world-rank",
    "aria-haspopup": "dialog" as const,
    "aria-label": t("boardLink", { stage: t("rank" + stage), rank: number }),
    onClick: () => onRanking?.(stage)
  };
  const arrow = (
    <svg
      className="yk-rank-arrow"
      aria-hidden="true"
      width="13"
      height="13"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d="m6 3 5 5-5 5" />
    </svg>
  );
  if (compact)
    return (
      <footer className="yk-stage-history">
        <button {...boardButton}>
          {t("world", { rank: number })}
          {arrow}
        </button>
        {date && <time dateTime={record.at}>{date}</time>}
        {percent && <span title={share ?? undefined}>{percent}</span>}
      </footer>
    );
  if (banner)
    return (
      <>
        <button {...boardButton}>
          <svg
            aria-hidden="true"
            viewBox="0 0 32 32"
            width="32"
            height="32"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinejoin="round"
            strokeLinecap="round"
          >
            <path d="M8 6H2.5C3 13 5 15 10 16m14-10h5.5C29 13 27 15 22 16M16 20v5m-6 3h12l-2-3h-8z" />
            <path
              d="M7.5 3.5h17C24 13 22 19 16 20 10 19 8 13 7.5 3.5Z"
              fill="currentColor"
              fillOpacity=".14"
            />
            <path
              d="m16 6 1.4 3.4 3.1 1-3.1 1.3L16 15l-1.4-3.3-3.1-1.3 3.1-1Z"
              fill="currentColor"
              stroke="none"
            />
          </svg>
          <span>
            <small>{t("worldRank")}</small>
            <strong>#{number}</strong>
          </span>
          {arrow}
        </button>
        {date && (
          <span className="yk-prestige-date">
            <small>{t("obtainedOn")}</small>
            <time dateTime={record.at}>{date}</time>
          </span>
        )}
        {percent && (
          <span className="yk-prestige-share" title={share ?? undefined}>
            <small>
              {t(
                stage === 1
                  ? "prestigePlayers"
                  : stage === 2
                    ? "elitePlayers"
                    : "masterPlayers"
              )}
            </small>
            <strong>{percent}</strong>
          </span>
        )}
      </>
    );
  return (
    <div className="yk-master-record">
      <strong className="yk-world-rank">{t("world", { rank: number })}</strong>
      {date && <time dateTime={record.at}>{t("completed", { date })}</time>}
      {percent && <span>{t("share", { percent })}</span>}
    </div>
  );
}
