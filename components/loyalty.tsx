"use client";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent
} from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { ranks, tierIndex, displayedTier } from "@/lib/ui/pro-loyalty";
function useRank(age: number) {
  const t = useTranslations("loyalty");
  const i = tierIndex(age);
  const rank = ranks[i];
  const label = (index: number) => t(("names.tier" + index) as "names.tier0");
  const duration = (n: number) =>
    n === 0
      ? t("now")
      : n % 12
        ? t("months", { n })
        : t("years", { n: n / 12 });
  const since = () =>
    age ? t("tenure", { age: t("months", { n: age }) }) : t("firstMonth");
  return { t, i, rank, label, duration, since, ranks };
}
function BadgeArt({
  rank,
  size
}: {
  rank: (typeof ranks)[number];
  size: number;
}) {
  const icon = (
    <Image unoptimized alt="" src={rank.src} width={size} height={size} />
  );
  if (rank.month < 6) return icon;
  return (
    <picture style={{ display: "contents" }}>
      <source
        media="(prefers-reduced-motion: reduce)"
        srcSet={rank.src.replace("/loyalty/", "/loyalty/still/")}
      />
      {icon}
    </picture>
  );
}
export function LoyaltyJump() {
  const t = useTranslations("loyalty");
  return (
    <a className="yl-jump" href="#badges-pro">
      <BadgeArt rank={ranks[ranks.length - 1]} size={28} />
      {t("jump")} ↓
    </a>
  );
}
function glow(color: string) {
  return { "--yl": color } as CSSProperties;
}
function RankList({
  age = 0,
  mode,
  first = 0,
  end,
  group,
  picker
}: {
  age?: number;
  mode: "public" | "mine" | "dialog";
  first?: number;
  end?: number;
  group?: string;
  picker?: {
    canChooseAny: boolean;
    shown: number;
    manual: boolean;
    busy: boolean;
    choose: (month: number) => void;
  };
}) {
  const { t, i, duration, label, ranks } = useRank(age);
  const limit = picker?.canChooseAny ? ranks.length - 1 : i;
  return (
    <ol start={first + 1} aria-label={group} className={"yl-list yl-" + mode}>
      {ranks.slice(first, end).map((r, j) => (
        <li
          key={r.name}
          style={glow(r.color)}
          aria-current={
            mode !== "public" && j + first === (picker?.shown ?? i)
              ? "step"
              : undefined
          }
          className={mode === "mine" && r.month > limit ? "yl-future" : ""}
        >
          <BadgeArt rank={r} size={112} />
          <b>{label(j + first)}</b>
          <span>{duration(r.month)}</span>
          {mode === "mine" && (
            <button
              className="yl-choose"
              type="button"
              disabled={r.month > limit || picker?.busy}
              aria-pressed={picker?.manual && picker.shown === r.month}
              aria-label={
                r.month > limit
                  ? t("lockedBadge", {
                      name: label(r.month),
                      time: duration(r.month)
                    })
                  : t("useBadge", { name: label(r.month) })
              }
              onClick={() => picker?.choose(r.month)}
            />
          )}
        </li>
      ))}
    </ol>
  );
}
export function BadgeSettingsLink({ onFollow }: { onFollow?: () => void }) {
  const t = useTranslations("loyalty");
  return (
    <Link
      href="/settings#pro-badges"
      className="yl-link yl-manage"
      onClick={event => {
        event.stopPropagation();
        onFollow?.();
      }}
    >
      {t("chooseBadge")} <span aria-hidden="true">→</span>
    </Link>
  );
}

export function LoyaltyShowcase({ signedIn }: { signedIn: boolean }) {
  const t = useTranslations("loyalty");
  return (
    <section id="badges-pro" className="yl-show" aria-labelledby="yl-heading">
      <p className="eyebrow">{t("title")}</p>
      <h2 id="yl-heading">{t("heading")}</h2>
      <p className="yl-text">{t("intro")}</p>
      <div className="yl-families">
        {(
          [
            ["start", 0, 1],
            ["metals", 1, 5],
            ["gems", 5, 9],
            ["legends", 9, 13]
          ] as const
        ).map(([group, first, end]) => {
          const title = t(`groups.${group}`);
          return (
            <div key={group}>
              <h3>{title}</h3>
              <RankList mode="public" first={first} end={end} group={title} />
            </div>
          );
        })}
      </div>
      {signedIn && <BadgeSettingsLink />}
    </section>
  );
}
function Streak({ months }: { months: number }) {
  const t = useTranslations("loyalty");
  return (
    <p className="yl-streak">
      <span aria-hidden="true">✦</span> {t("streak", { n: months })}
    </p>
  );
}
function Evolution({
  showSettings = false,
  shown,
  name,
  streak,
  age,
  close
}: {
  showSettings?: boolean;
  shown: number;
  name: string;
  streak: number;
  age: number;
  close: () => void;
}) {
  const { t, i, label, since } = useRank(age);
  const rank = ranks[shown];
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return createPortal(
    <dialog
      className="yl-modal"
      ref={ref}
      style={glow(rank.color)}
      aria-labelledby="yl-dialog-title"
      onCancel={event => {
        // The badge dialog can be opened from another modal via a portal.
        event.stopPropagation();
        close();
      }}
      onClick={e => {
        e.preventDefault();
        e.stopPropagation();
        if (e.target === ref.current) close();
      }}
    >
      <section>
        <button
          className="yl-x"
          type="button"
          aria-label={t("close")}
          onClick={close}
        >
          ×
        </button>
        <p className="eyebrow">Yokkai PRO</p>
        <h2 id="yl-dialog-title">{t("title")}</h2>
        <div className="yl-owner">
          <BadgeArt rank={rank} size={56} />
          <div>
            <b>
              {name} · {label(shown)}
            </b>
            <p>
              {since()} · {shown !== i && label(i) + " · "}
              {t("level", { n: i + 1 })}
            </p>
            <Streak months={streak} />
          </div>
        </div>
        {showSettings && <BadgeSettingsLink onFollow={close} />}
        <RankList mode="dialog" age={age} />
      </section>
    </dialog>,
    document.body
  );
}
async function saveBadge(month: number | null) {
  const [{ createClient }, { invalidatePlayerSnapshots }] = await Promise.all([
    import("@/utils/supabase/client"),
    import("@/lib/data/cards")
  ]);
  const { data, error } = await createClient().rpc("equip_pro_badge", {
    p_month: month
  });
  if (error || data !== month) throw new Error("BADGE_SAVE_FAILED");
  invalidatePlayerSnapshots(["profile"]);
}
export function LoyaltyProgress({
  canChooseAny = false,
  badgeMonth = null,
  age,
  streak
}: {
  canChooseAny?: boolean;
  badgeMonth?: number | null;
  age: number;
  streak: number;
}) {
  const { i, rank, label, duration, t, ranks } = useRank(age);
  const [open, setOpen] = useState(false);
  const next = ranks[i + 1];
  const router = useRouter();
  const [choice, setChoice] = useState<number | null>(badgeMonth);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle"
  );
  const shown = displayedTier(age, choice, canChooseAny);
  const manual = choice === shown;
  const busy = status === "saving";
  async function choose(month: number | null) {
    if (
      busy ||
      month === choice ||
      (month !== null && displayedTier(age, month, canChooseAny) !== month)
    )
      return;
    setStatus("saving");
    try {
      await saveBadge(month);
      setChoice(month);
      setStatus("saved");
      router.refresh();
    } catch {
      setStatus("error");
    }
  }
  return (
    <div id="pro-badges" className="yl-progress" style={glow(rank.color)}>
      <div className="yl-summary">
        <BadgeArt rank={rank} size={112} />
        <div className="yl-status">
          <div>
            <h3>{label(i)}</h3>
            <span>{t("level", { n: i + 1 })}</span>
          </div>
          <p>
            {age
              ? t("member", { age: t("months", { n: age }) })
              : t("firstMonth")}
          </p>
          <Streak months={streak} />
          {next && (
            <progress value={age} max={next.month} aria-label={t("title")} />
          )}
          <strong>
            {!next
              ? t("last")
              : t("next", {
                  name: label(i + 1),
                  time: duration(next.month)
                })}
          </strong>
        </div>
        <button
          type="button"
          className="yl-link"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          {t("all")} ↗
        </button>
      </div>
      <div className="yl-picker" style={glow(ranks[shown].color)}>
        <div className="yl-equipped">
          <BadgeArt rank={ranks[shown]} size={36} />
          <div>
            <small>{t("displayed")}</small>
            <b>{label(shown)}</b>
          </div>
        </div>
        <button
          type="button"
          className="yl-auto"
          role="switch"
          aria-checked={!manual}
          disabled={busy}
          onClick={() => choose(manual ? null : i)}
        >
          {t("automatic")}
          <span aria-hidden="true" />
        </button>
      </div>
      <p className="yl-hint">
        {canChooseAny
          ? t("adminHint")
          : manual
            ? t("manualHint")
            : t("autoHint")}
      </p>
      <div
        role="status"
        className={status === "error" ? "yl-error" : "sr-only"}
      >
        {status === "saving"
          ? t("saving")
          : status === "saved"
            ? t("saved", { name: label(shown) })
            : status === "error"
              ? t("saveError")
              : null}
      </div>
      <RankList
        mode="mine"
        age={age}
        picker={{ shown, manual, busy, choose, canChooseAny }}
      />
      {open && (
        <Evolution
          shown={shown}
          streak={streak}
          name={t("you")}
          age={age}
          close={() => setOpen(false)}
        />
      )}
    </div>
  );
}
export function MemberStar({
  name,
  badgeOverride = false,
  badgeMonth,
  streak,
  age,
  children
}: {
  name: string;
  badgeOverride?: boolean;
  badgeMonth?: number | null;
  streak: number;
  age: number;
  children?: React.ReactNode;
}) {
  const { i: earned, label, t, since } = useRank(age);
  const shown = displayedTier(age, badgeMonth, badgeOverride);
  const rank = ranks[shown];
  const level = t("level", { n: earned + 1 });
  const earnedName = shown !== earned ? label(earned) : null;
  const [popoverHost, setPopoverHost] = useState<Element | null>(null);
  const visible = popoverHost !== null;
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLSpanElement>(null),
    panel = useRef<HTMLDivElement>(null),
    timer = useRef<number>(0),
    touch = useRef(false);
  const clear = () => window.clearTimeout(timer.current);
  function show() {
    document.dispatchEvent(new Event("yokkai:badge-open"));
    clear();
    // Native dialogs sit above portals mounted on the body.
    setPopoverHost(anchor.current?.closest("dialog[open]") ?? document.body);
  }
  useLayoutEffect(() => {
    if (!visible || !panel.current || !anchor.current) return;
    const box = panel.current,
      rect = anchor.current.getBoundingClientRect();
    if (box.hasAttribute("popover")) box.showPopover?.();
    const scale =
      parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
    const { offsetWidth: w, offsetHeight: h } = box;
    const left = (rect.left + rect.width / 2) / scale - w / 2;
    const above = rect.top / scale - h - 6;
    const top = above >= 8 ? above : rect.bottom / scale + 6;
    box.style.left =
      Math.max(
        8,
        Math.min(document.documentElement.clientWidth / scale - w - 8, left)
      ) + "px";
    box.style.top =
      Math.max(8, Math.min(innerHeight / scale - h - 8, top)) + "px";
  }, [visible, rank, name, earnedName]);
  function hide() {
    if (!visible) return;
    clear();
    timer.current = window.setTimeout(() => setPopoverHost(null), 250);
  }
  function expand() {
    clear();
    setPopoverHost(null);
    setOpen(true);
  }
  useEffect(() => {
    if (!visible) return;
    const dismiss = () => setPopoverHost(null);
    function outside(e: Event) {
      if (
        !panel.current?.contains(e.target as Node) &&
        !anchor.current?.contains(e.target as Node)
      )
        dismiss();
    }
    function key(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (popoverHost instanceof HTMLDialogElement) e.preventDefault();
      dismiss();
    }
    document.addEventListener("yokkai:badge-open", dismiss);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    window.addEventListener("scroll", dismiss, true);
    window.addEventListener("resize", dismiss);
    return () => {
      clear();
      document.removeEventListener("yokkai:badge-open", dismiss);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
      window.removeEventListener("scroll", dismiss, true);
      window.removeEventListener("resize", dismiss);
    };
  }, [visible, popoverHost]);
  function activate(e: MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (touch.current && !visible) show();
    else expand();
  }
  return (
    <>
      <span
        ref={anchor}
        role="button"
        tabIndex={0}
        data-pro-badge="true"
        data-badge={rank.name}
        className="yl-star"
        aria-expanded={visible || open}
        aria-label={
          name +
          " · Yokkai PRO · " +
          label(shown) +
          (earnedName ? " · " + level + " · " + earnedName : "")
        }
        aria-haspopup="dialog"
        onPointerDown={e => {
          touch.current = e.pointerType !== "mouse";
          e.stopPropagation();
        }}
        onPointerEnter={e => {
          if (e.pointerType === "mouse" && !open) show();
        }}
        onPointerLeave={e => {
          if (e.pointerType === "mouse") hide();
        }}
        onKeyDown={e => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            expand();
          }
        }}
        onClick={activate}
      >
        {children ?? <BadgeArt rank={rank} size={24} />}
      </span>
      {popoverHost &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            aria-label={t("title")}
            style={glow(rank.color)}
            className="yl-pop"
            popover={popoverHost.tagName === "DIALOG" ? "manual" : undefined}
            onPointerEnter={clear}
            onPointerLeave={e => {
              if (e.pointerType === "mouse") hide();
            }}
            onClick={e => {
              e.preventDefault();
              e.stopPropagation();
            }}
          >
            <button
              type="button"
              className="yl-x"
              aria-label={t("close")}
              onClick={() => setPopoverHost(null)}
            >
              ×
            </button>
            <BadgeArt rank={rank} size={36} />
            <div className="yl-info">
              <strong>
                <b>{name}</b> · <span>{label(shown)}</span>
              </strong>
              <p>
                {level}
                {earnedName && (
                  <>
                    {" "}
                    ·{" "}
                    <span style={glow(ranks[earned].color)}>{earnedName}</span>
                  </>
                )}
              </p>
              <p>{since()}</p>
              <Streak months={streak} />
              <button
                type="button"
                className="yl-link"
                onClick={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  expand();
                }}
              >
                {t("discover")} →
              </button>
            </div>
          </div>,
          popoverHost
        )}
      {open && (
        <Evolution
          shown={shown}
          streak={streak}
          name={name}
          showSettings
          age={age}
          close={() => setOpen(false)}
        />
      )}
    </>
  );
}
