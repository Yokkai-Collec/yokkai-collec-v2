"use client";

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
import { RewardPack, type DayGift, type Prize } from "./login-legacy";
import { equippedFrame, LoginFrame } from "./login-frames";
import {
  invocationBackImage,
  isLoginBack
} from "@/lib/ui/booster-opening-document";

export const LAST_DAY = 365;

function Treasure({ gift: g }: { gift: DayGift }) {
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
  if (g.items.includes("solstice"))
    return (
      <Image
        className="pass-edition"
        src="/assets/legacy/solstice.png"
        width={60}
        height={90}
        alt=""
        draggable={false}
        unoptimized
      />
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
  label,
  onPick
}: {
  gift: DayGift;
  total: number;
  today: number;
  selected: boolean;
  label: string;
  onPick: (g: DayGift) => void;
}) {
  const t = useTranslations("dailyLogin");
  const current = g.day === today;
  const earned = g.day <= total;
  const type =
    g.featured && (g.items.length > 0 || g.day > 14)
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
          earned ? t("earned") : current ? t("today") : ""
        ]
          .filter(Boolean)
          .join(" · ")}
        aria-current={current ? "step" : undefined}
        aria-pressed={selected}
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
        </span>
        <strong>
          {g.items.length || g.packs ? (
            <>
              {g.items.length ? (
                <span>{t(g.items[0])}</span>
              ) : (
                !!g.karas && <span>{t("karas", { count: g.karas })}</span>
              )}
              {!!g.regular && <span>{t("regular", { count: g.regular })}</span>}
              {!!g.packs && (
                <span className="pass-decision">
                  {t("packs", { count: g.packs })}
                </span>
              )}
            </>
          ) : (
            label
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
  const drag = useRef<{ x: number; left: number; moved: boolean } | null>(null);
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
    const count = Math.max(1, Math.round(list.clientWidth / step));
    const start = Math.min(
      LAST_DAY - count + 1,
      Math.round(list.scrollLeft / step) + 1
    );
    return { step, count, start };
  }
  const measure = useCallback(() => {
    const { count, start } = metrics(),
      end = Math.min(start + count - 1, LAST_DAY);
    setRange(old =>
      old.start === start && old.end === end ? old : { start, end }
    );
  }, []);
  const go = useCallback(
    (day: number, focus = true, instant = false) => {
      const list = rail.current;
      if (!list || !all.length) return;
      const { step, count } = metrics();
      const left = (day - 1 - (focus ? Math.floor(count / 2) : 0)) * step;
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
          <span>{t("range", range)}</span>
          <button
            type="button"
            aria-label={t("nextDays")}
            disabled={range.end >= LAST_DAY}
            onClick={() => go(range.end + 1, false)}
          >
            ›
          </button>
        </div>
        <select
          className="day-jump"
          aria-label={t("jump")}
          value=""
          onChange={e => {
            setInspect(undefined);
            go(Number(e.target.value), true, true);
          }}
        >
          <option value="" disabled>
            {t("jump")}
          </option>
          <option value={today}>{t("backToday", { day: today })}</option>
          {all
            .filter(g => g.featured || g.day === 1)
            .map(g => (
              <option key={g.day} value={g.day}>
                {t("day", { n: g.day })} ·{" "}
                {g.items.length ? t(g.items[0]) : label(g)}
              </option>
            ))}
        </select>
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
            if (index >= 0 && index < LAST_DAY) go(index, true, true);
          }}
          onPointerDown={e => {
            if (e.pointerType === "mouse" && e.button === 0)
              drag.current = {
                x: e.clientX,
                left: e.currentTarget.scrollLeft,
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
            e.currentTarget.scrollLeft = state.left + dx;
          }}
          onLostPointerCapture={e => {
            delete e.currentTarget.dataset.dragging;
            drag.current = null;
          }}
          onPointerUp={e => {
            delete e.currentTarget.dataset.dragging;
            drag.current = null;
          }}
          onPointerCancel={() => {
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
                selected={inspect === g.day}
                label={label(g)}
                onPick={pick}
              />
            );
          })}
        </ol>
      )}
      <div className="pass-help" aria-live="polite">
        {selected ? (
          <button type="button" onClick={() => setInspect(undefined)}>
            {t("day", { n: selected.day })} · {label(selected)} ×
          </button>
        ) : away ? (
          <button type="button" onClick={() => go(today, true, true)}>
            ↩ {t("backToday", { day: today })}
          </button>
        ) : today === LAST_DAY ? (
          t("lastHint")
        ) : (
          t("slide")
        )}
      </div>
    </section>
  );
}
