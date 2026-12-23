"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { isLoginBack } from "@/lib/ui/booster-opening-document";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Modal } from "@/components/ui";
import { LoginTrack, LAST_DAY } from "./login-track";
import { DailyArt } from "@/components/daily-art";
import { createClient } from "@/utils/supabase/client";
import { invalidatePlayerSnapshots } from "@/lib/data/cards";
import "@/styles/daily-login.css";
import "@/styles/legacy-gallery.css";

import {
  GoldReward,
  LegacyGallery,
  RewardPack,
  type LegacyState,
  type Prize
} from "@/components/login-legacy";
type Calendar = Prize &
  LegacyState & {
    firstVisit: boolean;
    complete: boolean;
    claimed: boolean;
    granted: boolean;
    day: string;
    serverNow: number;
    resetAt: number;
    streak: number;
    best: number;
    equipped: string | null;
  };

function Icon({
  name,
  className = "icon"
}: {
  name: string;
  className?: string;
}) {
  return (
    <svg className={className} aria-hidden="true">
      <use href={"#daily-" + name} />
    </svg>
  );
}
function Countdown({ deadline }: { deadline: number }) {
  const t = useTranslations("dailyLogin");
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const remaining = Math.max(0, Math.ceil((deadline - now) / 1000));
  const clock = [
    Math.floor(remaining / 3600),
    Math.floor(remaining / 60) % 60,
    remaining % 60
  ]
    .map(n => String(n).padStart(2, "0"))
    .join(":");
  return (
    <div className="timer">
      <Icon name="clock" />
      <span>{t("resetTime")}</span>
      <strong role="timer" aria-label={t("time", { clock })}>
        {clock}
      </strong>
    </div>
  );
}

async function request(
  action: "visit" | "claim" | "equip" | "wear" | "remove",
  day?: string,
  title?: string
) {
  const { data, error } = await createClient().rpc("daily_login_bonus", {
    p_action: action,
    p_day: day ?? null,
    p_title: title ?? null
  });
  if (error || !data) throw new Error("DAILY_REWARD_UNAVAILABLE");
  const calendar = data as Calendar;
  return {
    ...calendar,
    deadline: Date.now() + calendar.resetAt - calendar.serverNow
  };
}

// A route transition can replace the topbar while the server is registering
// the visit. Keep that first response until a mounted instance can display it.
const visits = new Map<string, ReturnType<typeof request>>();
async function visitFor(userId: string) {
  let visit = visits.get(userId);
  if (!visit) {
    visit = request("visit");
    visits.set(userId, visit);
  }
  try {
    const result = await visit;
    if (result.deadline > Date.now()) return result;
    visits.delete(userId);
    throw new Error("DAILY_REWARD_EXPIRED");
  } catch (error) {
    if (visits.get(userId) === visit) visits.delete(userId);
    throw error;
  }
}

export default function DailyLogin({
  userId,
  pseudo,
  avatar,
  menu,
  onSelect
}: {
  userId: string;
  pseudo: string;
  avatar?: string | null;
  menu: HTMLElement | null;
  onSelect: () => void;
}) {
  const t = useTranslations("dailyLogin");

  const router = useRouter();
  const [calendar, setCalendar] =
    useState<Awaited<ReturnType<typeof request>>>();
  const [open, setOpen] = useState(false);
  const [canManage, setCanManage] = useState(false);
  useEffect(() => {
    if (!open) return;
    const ctrl = new AbortController();
    void createClient()
      .rpc("can_edit_login_gifts")
      .abortSignal(ctrl.signal)
      .then(({ data }) => {
        if (!ctrl.signal.aborted) setCanManage(data === true);
      });
    return () => ctrl.abort();
  }, [open, userId]);
  const [levels, setLevels] = useState<number | null>(null);
  const [focusDay, setFocusDay] = useState<number>();
  const [celebrate, setCelebrate] = useState(false);
  const showPreview = useCallback((day: number) => {
    setCelebrate(false);
    setLevels(day);
  }, []);
  const appearance = calendar?.worn.join(" ");
  useEffect(() => {
    if (!appearance) return;
    document.body.dataset.loginEffects = appearance;
    return () => {
      delete document.body.dataset.loginEffects;
    };
  }, [appearance]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const waiting = useRef(false);
  const deadline = calendar?.deadline;

  useEffect(() => {
    if (location.pathname.startsWith("/design-system/")) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    let pending = false;
    const visit = async () => {
      if (stopped || pending) return;
      clearTimeout(timer);
      if (deadline && deadline > Date.now() && !waiting.current) {
        timer = setTimeout(visit, deadline - Date.now() + 100);
        return;
      }
      if (
        document.hidden ||
        (!waiting.current &&
          document.querySelector("dialog[open]:not(.yk-daily)"))
      ) {
        timer = setTimeout(visit, 1000);
        return;
      }
      pending = true;
      try {
        const result = await visitFor(userId);
        if (stopped) return;
        if (
          document.hidden ||
          (!waiting.current &&
            document.querySelector("dialog[open]:not(.yk-daily)"))
        ) {
          timer = setTimeout(visit, 500);
          return;
        }
        visits.delete(userId);
        setCalendar(result);
        setError(false);
        if (result.firstVisit || waiting.current) {
          waiting.current = false;
          setFocusDay(undefined);
          setLevels(null);
          setOpen(true);
        }
      } catch {
        if (stopped) return;
        if (waiting.current) {
          setError(true);
          setOpen(true);
        }
        timer = setTimeout(visit, 60000);
      } finally {
        pending = false;
      }
    };
    timer = setTimeout(visit, waiting.current ? 0 : 450);
    document.addEventListener("visibilitychange", visit);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visit);
    };
  }, [userId, deadline, retry]);

  async function act(title?: string, mode?: "wear" | "remove") {
    if (!calendar || busy) return;
    setBusy(true);
    setError(false);
    try {
      const updated = await request(
        mode ?? (title ? "equip" : "claim"),
        calendar.day,
        title
      );
      const unlockedItems = updated.granted
        ? updated.milestones.find(m => m.days === updated.total)?.items
        : undefined;
      const unlockedEffect = unlockedItems?.some(
        id => id === "comet" || id === "prism"
      );
      // The pack opening provider and shop inventory are loaded on the server.
      if (isLoginBack(title) || unlockedItems?.some(isLoginBack)) {
        router.refresh();
      }
      setCalendar(
        title && calendar.day === updated.day
          ? { ...calendar, equipped: updated.equipped, worn: updated.worn }
          : updated
      );
      if (unlockedItems?.length) {
        setCelebrate(true);
        setLevels(updated.total);
      }
      if (title || (updated.granted && updated.title))
        window.dispatchEvent(
          new CustomEvent("yokkai:legacy-equipped", {
            detail: {
              userId,
              worn: updated.worn,
              title: updated.equipped,
              unlockedTitle: updated.granted ? updated.title : null
            }
          })
        );
      if (updated.granted || title)
        invalidatePlayerSnapshots(
          title
            ? ["profile"]
            : unlockedEffect
              ? ["balance", "profile", "collection"]
              : ["balance", "profile"],
          updated.packs || updated.regular ? "login-pack" : undefined
        );
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  function show() {
    onSelect();
    setLevels(null);
    waiting.current = true;
    setRetry(n => n + 1);
  }
  function label({ karas, packs, regular }: Prize) {
    return [
      karas ? t("karas", { count: karas }) : "",
      regular ? t("regular", { count: regular }) : "",
      packs ? t("packs", { count: packs }) : ""
    ]
      .filter(Boolean)
      .join(" + ");
  }
  function equipButton(title: string) {
    const equipped = title === calendar?.equipped;
    return (
      <button
        type="button"
        className="outline"
        disabled={busy || equipped}
        onClick={() => void act(title)}
      >
        {t(equipped ? "equipped" : "equip")}
      </button>
    );
  }
  const ready = !!calendar && !calendar.claimed && !calendar.complete;
  const totalDay = calendar ? calendar.total + Number(!calendar.claimed) : 1;
  const daily = calendar?.rewards?.find(g => g.day === totalDay);
  const next = calendar?.milestones.find(m => m.days > totalDay);
  const extra = calendar?.milestones.find(m => m.days === totalDay);
  const names = useTranslations("playerTitles.names");
  const bonusNames = extra
    ? [
        ...extra.items.map(id => t(id)),
        extra.title ? t("titleLabel", { name: names(extra.title) }) : ""
      ].filter(Boolean)
    : [];
  return (
    <>
      <DailyArt />
      {/* Keep the visit timer mounted even when the profile menu is closed. */}
      {menu &&
        createPortal(
          <button
            type="button"
            className="yk-account-action yk-daily-trigger"
            aria-haspopup="dialog"
            onClick={show}
          >
            <Icon name="gift" />
            {t("title")}
            {ready && <span className="sr-only">{t("pending")}</span>}
          </button>,
          menu
        )}
      {open &&
        createPortal(
          <Modal
            open={open}
            hideTitle
            onClose={() => {
              waiting.current = false;
              setOpen(false);
              setError(false);
            }}
            title={levels ? t("gallery") : t("title")}
            className="yk-daily"
          >
            {error && (
              <div role="alert" className="failure">
                {t("error")}{" "}
                <button
                  type="button"
                  onClick={() => {
                    waiting.current = true;
                    setRetry(n => n + 1);
                  }}
                >
                  {t("retry")}
                </button>
              </div>
            )}
            {calendar &&
              daily &&
              (levels ? (
                <LegacyGallery
                  key={levels}
                  initialDay={levels}
                  onClose={() => setOpen(false)}
                  calendar={calendar}
                  busy={busy}
                  onBack={() => {
                    setFocusDay(levels);
                    setLevels(null);
                  }}
                  act={act}
                  equipTitle={equipButton}
                  label={label}
                  pseudo={pseudo}
                  avatar={avatar}
                  celebrate={celebrate}
                />
              ) : (
                <div className="daily-board">
                  <section className="pass-intro">
                    <div className="pass-hero" aria-hidden="true">
                      <i />
                      <i />
                      <Icon name="gem" className="gem-one" />
                      <Icon name="gem" className="gem-two" />
                      <Icon name="star" className="shine" />
                      <span className="pass-fan">
                        <RewardPack regular />
                        <RewardPack />
                        <GoldReward />
                      </span>
                    </div>
                    <div className="pass-chip">
                      <Icon name={calendar.complete ? "cup" : "gift"} />
                      {t("progressDay", { day: totalDay, max: LAST_DAY })}
                    </div>
                    <h2>{calendar.complete ? t("finished") : t("title")}</h2>
                    <p>{calendar.complete ? t("all") : t("calendarHint")}</p>
                    {!calendar.complete && (
                      <Countdown deadline={calendar.deadline} />
                    )}
                  </section>
                  <LoginTrack
                    key={calendar.day}
                    initialFocus={focusDay ?? totalDay}
                    rewards={calendar.rewards}
                    total={calendar.total}
                    today={totalDay}
                    label={label}
                    preview={showPreview}
                  />
                  <section
                    className="pass-claim"
                    aria-live="polite"
                    data-ready={ready}
                  >
                    <div className="claim-info">
                      <div className="claim-day">
                        <Icon name={ready ? "gift" : "tick"} />
                        {t(ready ? "todayBonus" : "received", {
                          day: totalDay
                        })}
                      </div>
                      <strong>{label(daily)}</strong>
                      {bonusNames.length > 0 && (
                        <button
                          className="pass-extra"
                          type="button"
                          onClick={() => showPreview(totalDay)}
                        >
                          {bonusNames.join(" · ")} ›
                        </button>
                      )}
                    </div>
                    {ready ? (
                      <button
                        className="primary"
                        type="button"
                        disabled={busy}
                        onClick={() => void act()}
                      >
                        <Icon name="gift" />
                        {busy
                          ? t("claiming")
                          : t("claimAll") + " · " + t("day", { n: totalDay })}
                      </button>
                    ) : (
                      <button
                        className="outline"
                        type="button"
                        onClick={() =>
                          showPreview(extra?.days ?? next?.days ?? LAST_DAY)
                        }
                      >
                        {t("levels")} <span aria-hidden="true">›</span>
                      </button>
                    )}
                  </section>
                  {next && (
                    <button
                      className="daily-loyalty"
                      type="button"
                      onClick={() => showPreview(next.days)}
                    >
                      <Icon name="cup" />
                      <span>
                        {t("loyalty")} · {t("day", { n: next.days })}
                      </span>
                      <strong>
                        {next.items.length
                          ? next.items.map(id => t(id)).join(" · ")
                          : label(next)}
                      </strong>
                      <span aria-hidden="true">›</span>
                    </button>
                  )}
                  {canManage && (
                    <Link
                      className="manage-gifts"
                      prefetch={false}
                      href="/admin/login-rewards"
                      onClick={() => setOpen(false)}
                    >
                      {t("adminLink")} →
                    </Link>
                  )}
                </div>
              ))}
          </Modal>,
          document.body
        )}
    </>
  );
}
