"use client";

import { FinishIcon } from "./login-finish";
import { LoginBanner, isLoginBanner } from "./login-banner";
import Image from "next/image";
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState
} from "react";
import { useTranslations } from "next-intl";
import { createClient } from "@/utils/supabase/client";
import {
  GoldReward,
  RewardPack,
  type DayGift,
  type Prize
} from "./login-legacy";
import { equippedFrame, LoginFrame } from "./login-frames";
import { isLoginTitle, LoginInsignia } from "./login-title";
import {
  invocationBackImage,
  isLoginBack
} from "@/lib/ui/booster-opening-document";

export const LAST_DAY = 365;

function Treasure({ gift: g }: { gift: DayGift }) {
  if (g.items.includes("gold_pack")) return <GoldReward />;
  const banner = g.items.find(isLoginBanner);
  if (banner) return <LoginBanner item={banner} still />;
  const effect = g.items.find(id => id === "comet" || id === "prism");
  if (effect) return <FinishIcon item={effect} />;
  const back = g.items.find(isLoginBack);
  if (back)
    return (
      <Image
        className="pass-edition"
        src={invocationBackImage(back)}
        width={60}
        height={84}
        alt=""
        draggable={false}
        unoptimized
      />
    );
  const frame = g.items.length && equippedFrame(g.items);
  if (frame)
    return (
      <span className="frame-sample">
        <LoginFrame {...frame} still />
      </span>
    );
  if (g.items.length)
    return (
      <svg className="pass-badge">
        <use href="#daily-badge" />
      </svg>
    );
  if (g.packs || g.regular)
    return (
      <>
        {!!g.regular && <RewardPack regular />}
        {!!g.packs && <RewardPack />}
      </>
    );
  return (
    <>
      {Array.from(
        { length: g.karas >= 40 ? 3 : g.karas >= 25 ? 2 : 1 },
        (_, i) => (
          <svg key={i} className="pass-karas">
            <use href="#daily-gem" />
          </svg>
        )
      )}
    </>
  );
}

const Gift = memo(function Gift({
  gift: g,
  total,
  today,
  selected,
  tabStop,
  label,
  onPick
}: {
  gift: DayGift;
  total: number;
  today: number;
  selected: boolean;
  tabStop: boolean;
  label: string;
  onPick: (g: DayGift) => void;
}) {
  const t = useTranslations("dailyLogin");
  const current = g.day === today;
  const names = useTranslations("playerTitles.names");
  const earned = g.day <= total;
  const more =
    g.items.length -
    1 +
    Number(!!g.title) +
    Number(!!g.regular) +
    Number(!!g.packs);
  const type =
    g.items.length > 0
      ? "special"
      : g.packs
        ? "decision"
        : g.regular
          ? "regular"
          : "gem";
  return (
    <li data-current={current} data-paid={earned} data-type={type}>
      <button
        type="button"
        className="inspect-day"
        aria-label={[
          t("day", { n: g.day }),
          label,
          ...g.items.map(id => t(id)),
          g.title ? t("titleLabel", { name: names(g.title) }) : "",
          earned ? t("earned") : current ? t("today") : ""
        ]
          .filter(Boolean)
          .join(" · ")}
        aria-current={current ? "step" : undefined}
        tabIndex={tabStop ? 0 : -1}
        aria-pressed={g.featured ? undefined : selected}
        onClick={() => onPick(g)}
      >
        {current && (
          <span className="pass-now">{earned ? t("earned") : t("today")}</span>
        )}
        <span className="pass-day">{t("day", { n: g.day })}</span>
        {earned ? (
          <svg className="icon pass-tick">
            <use href="#daily-tick" />
          </svg>
        ) : g.featured ? (
          <span className="pass-star">✦</span>
        ) : null}
        <span className="pass-art" aria-hidden="true">
          <Treasure gift={g} />
          {isLoginTitle(g.title) && <LoginInsignia id={g.title} />}
        </span>
        <strong>
          {g.items.length > 0 && (
            <span className="pass-item">{t(g.items[0])}</span>
          )}
          {!!g.karas && (
            <span className="pass-value">{t("karas", { count: g.karas })}</span>
          )}
          {g.items.length > 0 ? (
            more > 0 && (
              <span className="pass-more">
                {t("moreGifts", { count: more })}
              </span>
            )
          ) : (
            <>
              {!!g.regular && <span>{t("regular", { count: g.regular })}</span>}
              {!!g.packs && (
                <span className="pass-decision">
                  {t("packs", { count: g.packs })}
                </span>
              )}
            </>
          )}
        </strong>
      </button>
    </li>
  );
});

export function LoginTrack({
  rewards,
  total,
  today,
  label,
  preview,
  initialFocus
}: {
  rewards: DayGift[];
  total: number;
  today: number;
  label: (gift: Prize) => string;
  preview: (day: number) => void;
  initialFocus: number;
}) {
  const t = useTranslations("dailyLogin");
  const [all, setAll] = useState<DayGift[]>([]);
  const [retry, setRetry] = useState(0);
  const [failed, setFailed] = useState(false);
  const [inspect, setInspect] = useState<number>();
  const [range, setRange] = useState({ start: 1, end: 7 });
  const rail = useRef<HTMLOListElement>(null);
  const drag = useRef<{
    x: number;
    left: number;
    scale: number;
    moved: boolean;
  } | null>(null);
  const selected =
    inspect && (rewards.find(g => g.day === inspect) ?? all[inspect - 1]);
  useEffect(() => {
    const ctrl = new AbortController();
    void createClient()
      .rpc("login_gifts", { p_first: 1, p_count: LAST_DAY })
      .abortSignal(ctrl.signal)
      .then(({ error, data }) => {
        if (ctrl.signal.aborted) return;
        if (error || data?.length !== LAST_DAY) {
          setFailed(true);
          return;
        }
        setAll(data as DayGift[]);
      });
    return () => ctrl.abort();
  }, [retry]);

  function metrics() {
    const list = rail.current!;
    // Measure in layout pixels even when the game scales the entire dialog.
    const first = list.children[0] as HTMLElement;
    const last = list.children[LAST_DAY - 1] as HTMLElement;
    const step = (last.offsetLeft - first.offsetLeft) / (LAST_DAY - 1);
    // The portal can mount before the dialog has a layout. ResizeObserver retries.
    if (step <= 0 || !list.clientWidth) return null;
    const count = Math.max(1, Math.floor(list.clientWidth / step));
    const start = Math.min(
      LAST_DAY - count + 1,
      Math.max(1, Math.round(list.scrollLeft / step) + 1)
    );
    return { step, count, start };
  }
  const measure = useCallback(() => {
    const layout = metrics();
    if (!layout) return;
    const { count, start } = layout;
    const end = Math.min(start + count - 1, LAST_DAY);
    setRange(old =>
      old.start === start && old.end === end ? old : { start, end }
    );
  }, []);
  const go = useCallback(
    (day: number, focus = true, instant = false) => {
      const list = rail.current;
      if (!list || !all.length) return;
      const layout = metrics();
      if (!layout) return;
      const { step, count } = layout;
      const offset = focus ? Math.floor(count / 3) : 0;
      const left = (day - 1 - offset) * step;
      list.scrollTo({
        left,
        behavior:
          instant ||
          window.matchMedia("(prefers-reduced-motion: reduce)").matches
            ? "instant"
            : "smooth"
      });
    },
    [all.length]
  );
  useLayoutEffect(() => {
    const list = rail.current;
    if (!list || !all.length) return;
    const center = () => {
      go(initialFocus, true, true);
      measure();
    };
    center();
    const observer = new ResizeObserver(center);
    observer.observe(list);
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.shiftKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY))
        return;
      if (
        (e.deltaY < 0 && list.scrollLeft <= 1) ||
        (e.deltaY > 0 &&
          list.scrollLeft + list.clientWidth >= list.scrollWidth - 1)
      )
        return;
      e.preventDefault();
      list.scrollLeft += e.deltaY * (e.deltaMode === 1 ? 32 : 1);
    };
    list.addEventListener("wheel", wheel, { passive: false });
    return () => {
      observer.disconnect();
      list.removeEventListener("wheel", wheel);
    };
  }, [all, initialFocus, go, measure]);
  const pick = useCallback(
    (g: DayGift) => {
      if (g.featured) preview(g.day);
      else setInspect(prev => (prev === g.day ? undefined : g.day));
    },
    [preview]
  );
  const perView = range.end - range.start + 1;
  const away = today < range.start || today > range.end;
  const visibleSelection =
    selected && selected.day >= range.start && selected.day <= range.end
      ? selected
      : undefined;
  return (
    <section className="daily-sheet">
      <div className="sheet-heading">
        <div className="day-pager">
          <button
            type="button"
            aria-label={t("prevDays")}
            disabled={range.start <= 1}
            onClick={() => go(range.start - perView, false)}
          >
            ‹
          </button>
          <span aria-live="polite">{t("range", range)}</span>
          <button
            type="button"
            aria-label={t("nextDays")}
            disabled={range.end >= LAST_DAY}
            onClick={() => go(range.end + 1, false)}
          >
            ›
          </button>
        </div>
      </div>
      {failed ? (
        <div className="pass-loading" role="alert">
          {t("error")}{" "}
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setRetry(v => v + 1);
            }}
          >
            {t("retry")}
          </button>
        </div>
      ) : !all.length ? (
        <div className="pass-loading">{t("loading")}</div>
      ) : (
        <ol
          className="pass-rail"
          ref={rail}
          onScroll={measure}
          onKeyDown={e => {
            const list = e.currentTarget;
            const item = (e.target as HTMLElement).closest("li");
            if (!item) return;
            const i = Array.prototype.indexOf.call(list.children, item);
            const index =
              e.key === "ArrowLeft"
                ? i - 1
                : e.key === "ArrowRight"
                  ? i + 1
                  : e.key === "Home"
                    ? 0
                    : e.key === "End"
                      ? LAST_DAY - 1
                      : null;
            if (index === null) return;
            e.preventDefault();
            list.children[index]
              ?.querySelector("button")
              ?.focus({ preventScroll: true });
            if (index >= 0 && index < LAST_DAY) go(index + 1, true, true);
          }}
          onPointerDown={e => {
            if (e.pointerType === "mouse" && e.button === 0)
              drag.current = {
                x: e.clientX,
                left: e.currentTarget.scrollLeft,
                scale:
                  e.currentTarget.offsetWidth /
                  e.currentTarget.getBoundingClientRect().width,
                moved: false
              };
          }}
          onPointerMove={e => {
            const state = drag.current;
            if (!state || !(e.buttons & 1)) return;
            const dx = state.x - e.clientX;
            if (!state.moved && Math.abs(dx) < 5) return;
            state.moved = true;
            e.currentTarget.setPointerCapture(e.pointerId);
            e.currentTarget.dataset.dragging = "true";
            e.currentTarget.scrollLeft = state.left + dx * state.scale;
          }}
          onLostPointerCapture={e => {
            delete e.currentTarget.dataset.dragging;
            drag.current = null;
          }}
          onPointerUp={e => {
            delete e.currentTarget.dataset.dragging;
            drag.current = null;
          }}
          onPointerCancel={e => {
            delete e.currentTarget.dataset.dragging;
            drag.current = null;
          }}
        >
          {all.map(row => {
            const g = rewards.find(r => r.day === row.day) ?? row;
            return (
              <Gift
                key={g.day}
                gift={g}
                total={total}
                today={today}
                selected={visibleSelection?.day === g.day}
                tabStop={g.day === (away ? range.start : today)}
                label={label(g)}
                onPick={pick}
              />
            );
          })}
        </ol>
      )}
      <div className="pass-help" aria-live="polite">
        {away && all.length ? (
          <button
            type="button"
            onClick={() => {
              setInspect(undefined);
              go(today, true, true);
              rail.current?.children[today - 1]
                ?.querySelector("button")
                ?.focus({ preventScroll: true });
            }}
          >
            ↩ {t("backToday", { day: today })}
          </button>
        ) : visibleSelection ? (
          <button type="button" onClick={() => setInspect(undefined)}>
            {t("day", { n: visibleSelection.day })} · {label(visibleSelection)}{" "}
            ×
          </button>
        ) : range.end === LAST_DAY ? (
          t("lastHint")
        ) : (
          <span>
            {t("slide")} <span aria-hidden="true">→</span>
          </span>
        )}
      </div>
    </section>
  );
}
