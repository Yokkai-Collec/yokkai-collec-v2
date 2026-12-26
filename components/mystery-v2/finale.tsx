import { useTranslations } from "next-intl";
import {
  entryCutoffSeconds,
  responseSeconds,
  type FinalePhase
} from "@/lib/ui/mystery-v2-rules";
import { Icon } from "./art";
import s from "./finale.module.css";

export function SpectatorNotice() {
  const t = useTranslations("mysteryV2.finale");
  return (
    <div className={s.spectator} role="status">
      <b>
        <Icon name="lock" size={16} />
        {t("watching")}
      </b>
      <p>{t("spectator")}</p>
    </div>
  );
}

export function Finale({
  phase,
  count,
  seconds,
  joined
}: {
  phase: FinalePhase;
  count: number;
  seconds: number;
  joined: boolean;
}) {
  const t = useTranslations("mysteryV2.finale");
  const sudden = phase === "sudden";
  const warning = phase === "warning";
  const untilLock = seconds - entryCutoffSeconds;
  const title = warning ? "warning" : sudden ? "sudden" : "locked";
  const message = warning
    ? joined
      ? "qualified"
      : "join"
    : sudden
      ? "reset"
      : seconds <= responseSeconds
        ? "last"
        : "only";
  return (
    <div className={s.bar} data-phase={phase}>
      <div className={s.status} role="status">
        <b>
          <Icon
            name={warning ? "clock" : sudden ? "flame" : "lock"}
            size={18}
          />
          {t(title)}
        </b>
        {!warning && (
          <span>
            <Icon name={sudden ? "lock" : "group"} size={15} />
            {t("count", { count })}
          </span>
        )}
        <p>{t(message)}</p>
      </div>
      {warning && (
        <strong className={s.time} role="timer" aria-label={t("untilLock")}>
          {String(Math.floor(untilLock / 60)).padStart(2, "0")}:
          {String(untilLock % 60).padStart(2, "0")}
        </strong>
      )}
      {sudden && (
        <div className={s.track} aria-hidden="true">
          <i style={{ transform: `scaleX(${seconds / responseSeconds})` }} />
        </div>
      )}
    </div>
  );
}
