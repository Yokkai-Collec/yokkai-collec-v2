"use client";
import { GoalIcon } from "@/components/goal-icon";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useId } from "react";
import { useTranslations, useFormatter } from "next-intl";
import { Button, Karas, Toast } from "@/components/ui";
import {
  getMissions,
  claimMissionMilestone,
  type Missions,
  type MissionGauge
} from "@/lib/data/missions";
import { gameErrorKey } from "@/i18n/game-messages";

function ResetCountdown({
  end,
  serverNow,
  onReset
}: {
  end: string;
  serverNow: string;
  onReset: () => void;
}) {
  const t = useTranslations("missionUi");
  const [remaining, setRemaining] = useState(() =>
    Math.max(0, Math.ceil((Date.parse(end) - Date.parse(serverNow)) / 1000))
  );
  const reset = useRef(onReset);
  useEffect(() => {
    reset.current = onReset;
  }, [onReset]);
  useEffect(() => {
    const started = performance.now();
    const duration = Date.parse(end) - Date.parse(serverNow);
    let expired = false;
    const tick = () => {
      const seconds = Math.max(
        0,
        Math.ceil((duration - performance.now() + started) / 1000)
      );
      setRemaining(seconds);
      if (seconds === 0 && !expired) {
        expired = true;
        reset.current();
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [end, serverNow]);
  return (
    <span className="yk-mission-countdown">
      <GoalIcon kind="clock" />
      {t("resetsIn", {
        days: Math.floor(remaining / 86400),
        hours: Math.floor(remaining / 3600) % 24,
        minutes: Math.floor(remaining / 60) % 60,
        seconds: remaining % 60
      })}
    </span>
  );
}
export function MissionGauges({
  data,
  compact = false,
  busy,
  onClaim,
  onRefresh
}: {
  data: Missions;
  compact?: boolean;
  busy?: string | null;
  onClaim: (g: MissionGauge, p: number) => void;
  onRefresh: () => void;
}) {
  const t = useTranslations("missionUi");
  const fmt = useFormatter();
  const listId = useId();
  const previewCount = data.periods.every(g => g.points === 100) ? 0 : 3;
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  return (
    <section className="yk-missions" aria-label={t("title")}>
      <header className="yk-mission-heading">
        <h2 className="sr-only">{t("title")}</h2>
        <p>{t(previewCount ? "intro" : "allDone")}</p>
        {data.pro && (
          <span className="yk-mission-pro">
            <GoalIcon kind="pro" />
            {t("proBonus")}
          </span>
        )}
      </header>
      {!data.active ? (
        <div role="status" className="yk-mission-launch">
          <p>{t("launch")}</p>
          <ResetCountdown
            end={data.launchAt}
            serverNow={data.serverNow}
            onReset={onRefresh}
          />
        </div>
      ) : (
        <div className="yk-mission-gauges">
          {data.periods.map(g => {
            const open = expanded[g.period];
            const ordered = [...g.missions].sort((a, b) => {
              const doneA = a.current >= a.target;
              const doneB = b.current >= b.target;
              if (doneA || doneB) return Number(doneA) - Number(doneB);
              return b.current / b.target - a.current / a.target;
            });
            const visible = compact
              ? ordered.filter(m => m.current < m.target).slice(0, 2)
              : open
                ? ordered
                : ordered.slice(0, previewCount);
            return (
              <article
                className="yk-mission-gauge"
                key={g.period}
                data-period={g.period}
              >
                <header>
                  <h3>
                    <GoalIcon kind={g.period} />
                    {t(g.period)}
                  </h3>
                  <ResetCountdown
                    end={g.endsAt}
                    serverNow={data.serverNow}
                    onReset={onRefresh}
                  />
                  <div className="yk-mission-meter">
                    <strong className="yk-mission-score">
                      {fmt.number(g.points)}
                      <span>/100</span>
                    </strong>
                    <progress
                      max={100}
                      value={g.points}
                      aria-label={t("gaugeLabel", { period: t(g.period) })}
                    />
                    {g.points === 100 && (
                      <span className="yk-mission-done" title={t("complete")}>
                        <GoalIcon kind="check" />
                        {t("full")}
                      </span>
                    )}
                  </div>
                </header>
                <ul
                  className="yk-mission-milestones"
                  aria-label={t("milestones")}
                >
                  {g.milestones.map(m => (
                    <li
                      key={m.points}
                      className={
                        m.claimedAt
                          ? "is-claimed"
                          : g.points >= m.points
                            ? "is-ready"
                            : ""
                      }
                    >
                      <span>
                        <GoalIcon
                          kind={
                            m.claimedAt
                              ? "check"
                              : g.points >= m.points
                                ? "gift"
                                : "lock"
                          }
                        />
                        {t("points", { count: m.points })}
                      </span>
                      <Karas amount={m.reward} />
                      {m.claimedAt || g.points < m.points ? (
                        <span className="sr-only">
                          {m.claimedAt ? t("claimed") : t("lockedLabel")}
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="yk-claim-area"
                          disabled={Boolean(busy)}
                          aria-label={
                            busy === `${g.period}-${m.points}`
                              ? t("claiming")
                              : t("claimTier", {
                                  amount: m.reward,
                                  points: m.points
                                })
                          }
                          onClick={() => onClaim(g, m.points)}
                        />
                      )}
                    </li>
                  ))}
                </ul>
                <ul className="yk-mission-list" id={listId + g.period}>
                  {visible.map(m => (
                    <li
                      key={m.id}
                      className={m.current >= m.target ? "is-complete" : ""}
                    >
                      <span className="yk-mission-symbol">
                        <GoalIcon
                          kind={m.current >= m.target ? "check" : m.category}
                        />
                      </span>
                      <div>
                        <p>
                          {t(`objectives.${m.metric}`, { count: m.target })}
                        </p>
                        <span>
                          {m.target > 1 && m.current < m.target && (
                            <i aria-hidden="true">
                              <i
                                style={{
                                  width:
                                    Math.min(
                                      100,
                                      (m.current / m.target) * 100
                                    ) + "%"
                                }}
                              />
                            </i>
                          )}
                          {t("missionProgress", {
                            current: Math.min(m.current, m.target),
                            target: m.target
                          })}
                        </span>
                      </div>
                      <strong>
                        {m.current >= m.target
                          ? t("donePoints", { count: m.points })
                          : t("missionPoints", { count: m.points })}
                      </strong>
                    </li>
                  ))}
                </ul>
                {!compact && g.missions.length > previewCount && (
                  <button
                    type="button"
                    className="yk-missions-more"
                    aria-expanded={Boolean(open)}
                    aria-controls={listId + g.period}
                    onClick={() =>
                      setExpanded(old => ({ ...old, [g.period]: !open }))
                    }
                  >
                    {open
                      ? t("collapse")
                      : t("expand", { count: g.missions.length })}
                    <GoalIcon kind="down" />
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}
      {compact && (
        <Link
          className="yk-button yk-button-secondary"
          href="/achievements#missions"
        >
          {t("viewAll")}
        </Link>
      )}
    </section>
  );
}
export function MissionsPanel({ compact = false }: { compact?: boolean }) {
  const t = useTranslations("missionUi");
  const rootT = useTranslations();
  const [data, setData] = useState<Missions | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState("");
  const mounted = useRef(false);
  const inFlight = useRef(false);
  const refresh = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    try {
      const next = await getMissions();
      if (mounted.current) {
        setData(next);
        setError("");
      }
    } catch (reason) {
      if (mounted.current)
        setError(gameErrorKey(reason, "missionUi.unavailable"));
    } finally {
      inFlight.current = false;
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    void Promise.resolve().then(refresh);
    const focus = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    return () => {
      mounted.current = false;
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
    };
  }, [refresh]);
  async function claim(g: MissionGauge, p: number) {
    if (busy) return;
    setBusy(`${g.period}-${p}`);
    try {
      const result = await claimMissionMilestone(g, p);
      setToast(t("rewardClaimed", { amount: result.reward }));
      await refresh();
    } catch (reason) {
      setError(gameErrorKey(reason, "missionUi.unavailable"));
    } finally {
      setBusy(null);
    }
  }
  return (
    <div id="missions">
      {error && (
        <p role="alert" className="yk-social-alert">
          {rootT(error)}{" "}
          <Button onClick={() => void refresh()}>{t("retry")}</Button>
        </p>
      )}
      {data ? (
        <MissionGauges
          data={data}
          compact={compact}
          busy={busy}
          onClaim={(g, p) => void claim(g, p)}
          onRefresh={() => void refresh()}
        />
      ) : (
        !error && <p role="status">{t("loading")}</p>
      )}
      <Toast message={toast} onDismiss={() => setToast("")} />
    </div>
  );
}
