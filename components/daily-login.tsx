"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  invocationBackImage,
  isLoginBack
} from "@/lib/ui/booster-opening-document";
import { useEffect, useRef, useState } from "react";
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
      {t("time", { clock })}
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
  avatar
}: {
  userId: string;
  pseudo: string;
  avatar?: string | null;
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
  const showPreview = (day: number) => {
    setCelebrate(false);
    setLevels(day);
  };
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
      // The pack opening provider and shop inventory are loaded on the server.
      if (
        isLoginBack(title) ||
        (updated.granted &&
          updated.milestones.some(
            m => m.days === updated.total && m.items.some(isLoginBack)
          ))
      ) {
        router.refresh();
      }
      setCalendar(
        title && calendar.day === updated.day
          ? { ...calendar, equipped: updated.equipped, worn: updated.worn }
          : updated
      );
      if (
        updated.granted &&
        updated.milestones.some(m => m.days === updated.total && m.items.length)
      ) {
        setCelebrate(true);
        setLevels(updated.total);
      }
      if (title)
        window.dispatchEvent(
          new CustomEvent("yokkai:legacy-equipped", {
            detail: { userId, worn: updated.worn, title: updated.equipped }
          })
        );
      if (updated.granted || title)
        invalidatePlayerSnapshots(
          title ? ["profile"] : ["balance", "profile"],
          updated.packs || updated.regular ? "login-pack" : undefined
        );
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  function show() {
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
  const ready = calendar && !calendar.claimed && !calendar.complete;
  const totalDay = calendar ? calendar.total + Number(!calendar.claimed) : 1;
  const daily = calendar?.rewards?.find(g => g.day === totalDay);
  const next = calendar?.milestones.find(m => m.days > calendar.total);
  const extra = calendar?.milestones.find(m => m.days === totalDay);
  const edition = extra?.items.find(i => i === "solstice" || i === "immortal");
  const back = extra?.items.find(isLoginBack);
  const buttonLabel = ready ? t("title") + " · " + t("pending") : t("title");
  return (
    <>
      <DailyArt />
      <button
        type="button"
        title={buttonLabel}
        aria-label={buttonLabel}
        aria-haspopup="dialog"
        className="yk-icon-button yk-daily-trigger"
        onClick={show}
      >
        <Icon name="gift" />
        {ready && <span />}
      </button>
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
                      {back ? (
                        <Image
                          src={invocationBackImage(back)}
                          width={110}
                          height={154}
                          unoptimized
                          alt=""
                          className="hero-card"
                        />
                      ) : edition ? (
                        <Image
                          src={"/assets/legacy/" + edition + ".png"}
                          width={110}
                          height={165}
                          unoptimized
                          alt=""
                          className="hero-card"
                        />
                      ) : (
                        <RewardPack />
                      )}
                    </div>
                    <div className="pass-chip">
                      <Icon name={calendar.complete ? "cup" : "gift"} />
                      {t("progressDay", { day: totalDay, max: LAST_DAY })}
                    </div>
                    <h2>{calendar.complete ? t("finished") : t("title")}</h2>
                    <p>{calendar.complete ? t("all") : t("calendarHint")}</p>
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
                  <section className="pass-claim" aria-live="polite">
                    {extra && !ready && (
                      <button
                        type="button"
                        className="pass-extra"
                        onClick={() => showPreview(extra.days)}
                      >
                        <Icon name="cup" />
                        <span>
                          {t("day", { n: totalDay })} ·{" "}
                          {[...extra.items.map(id => t(id)), label(daily)]
                            .filter(Boolean)
                            .join(" + ")}{" "}
                          ›
                        </span>
                      </button>
                    )}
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
                          : extra
                            ? t("claimAll") + " · " + t("day", { n: totalDay })
                            : t("claimNamed", { reward: label(daily) })}
                      </button>
                    ) : (
                      !calendar.complete && (
                        <span className="pass-paid">
                          <Icon name="tick" />
                          {t("received", { day: totalDay }) +
                            " · " +
                            label(daily)}
                        </span>
                      )
                    )}
                    {totalDay < LAST_DAY && (
                      <Countdown deadline={calendar.deadline} />
                    )}
                  </section>
                  <section className="daily-loyalty">
                    <Icon name="badge" className="emblem" />
                    <div className="loyalty-info">
                      <h3>
                        {t(next ? "loyalty" : "complete")}{" "}
                        <span>
                          ·{" "}
                          {next
                            ? t("day", { n: next.days })
                            : t("lifetime", { count: calendar.total })}
                        </span>
                      </h3>
                      {next ? (
                        <>
                          <div className="loyalty-track">
                            <span
                              style={{
                                width: (calendar.total / next.days) * 100 + "%"
                              }}
                            />
                          </div>
                          <p>
                            <strong>
                              {[...next.items.map(id => t(id)), label(next)]
                                .filter(Boolean)
                                .join(" + ")}
                            </strong>
                          </p>
                        </>
                      ) : null}
                      <p className="loyalty-hint">
                        {next
                          ? !calendar.claimed && next.days === totalDay
                            ? t("availableNow")
                            : t("daysLeft", {
                                count: next.days - calendar.total
                              })
                          : t("completeHint")}
                      </p>
                    </div>
                    <button
                      className="outline"
                      type="button"
                      onClick={() => showPreview(next?.days ?? LAST_DAY)}
                    >
                      {t("levels")}
                      <span aria-hidden="true">›</span>
                    </button>
                  </section>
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
