import { useEffect, useId, useRef, type ReactNode } from "react";
import { useSyncExternalStore, type CSSProperties } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Icon } from "./art";
import type { GuideTopic } from "./guide";
import { BonusShowcase } from "./bonus-showcase";
import {
  lrTiers,
  windTiers,
  specialThreshold,
  type Edition,
  type MysteryRates,
  shinyLimit,
  shinyTiers
} from "@/lib/ui/mystery-v2-rules";

export function AuctionClues({
  category,
  license,
  categoryWait,
  licenseWait,
  extended = false
}: {
  category: string | null;
  license: string | null;
  categoryWait?: string;
  licenseWait?: string;
  extended?: boolean;
}) {
  const t = useTranslations("mysteryV2");
  const hints = [
    [t("category"), category, categoryWait ?? t("stage0"), "layers"],
    [t("license"), license, licenseWait ?? t("stage1"), "book"]
  ] as const;
  return (
    <div className="mv-clues">
      {hints.map(([title, value, when, icon]) => (
        <div key={icon} className={value ? "mv-shown" : ""}>
          <Icon name={value ? icon : "lock"} size={20} />
          <div>
            <span>{title}</span>
            <b>{value ?? when}</b>
          </div>
        </div>
      ))}
      <div className="mv-final-clue">
        <Icon name="lock" size={20} />
        <div>
          <span>{t("mysteryCard")}</span>
          <b>{t(extended ? "finale.atClose" : "revealAt")}</b>
        </div>
      </div>
    </div>
  );
}

export function Dialog({
  title,
  close,
  className = "",
  children
}: {
  title: string;
  close: () => void;
  className?: string;
  children: ReactNode;
}) {
  const t = useTranslations("mysteryV2");
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      className={`mv-dialog ${className}`}
      ref={ref}
      aria-labelledby={titleId}
      onCancel={event => {
        event.preventDefault();
        close();
      }}
      onClick={e => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div>
        <header>
          <h2 id={titleId}>{title}</h2>
          <button className="mv-icon" onClick={close} aria-label={t("close")}>
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
export function Gold({ amount }: { amount: number }) {
  return (
    <span className="mv-gold">
      <i className="yk-karas-gem" aria-hidden="true" />
      {useFormatter().number(amount)}
    </span>
  );
}
function subscribeToWidth(update: () => void) {
  window.addEventListener("resize", update);
  return () => window.removeEventListener("resize", update);
}

function cardsPerRow() {
  if (window.matchMedia("(max-width: 480px)").matches) return 2;
  if (window.matchMedia("(max-width: 640px)").matches) return 3;
  if (window.matchMedia("(max-width: 960px)").matches) return 4;
  return 6;
}

export function useHistoryColumns() {
  return useSyncExternalStore(subscribeToWidth, cardsPerRow, () => 2);
}
export function ShinyHint({
  misses,
  active
}: {
  misses: number;
  active: boolean;
}) {
  const t = useTranslations("mysteryV2");
  const next = shinyTiers.find(tier => tier.misses > misses);
  if (!next) return t(active ? "guaranteeNow" : "guaranteeNext");
  if (active && next.misses - misses === 1) {
    return next.misses === shinyLimit
      ? t("oneLeft")
      : t("riseNext", { rate: next.rate });
  }
  return t("nextTier", { n: next.misses - misses, rate: next.rate });
}

export function ShinyDetails({ rate }: { rate: number }) {
  const t = useTranslations("mysteryV2");
  const fmt = useFormatter();
  return (
    <>
      <p>{t("legendaryOdds")}</p>
      {shinyTiers.map((tier, i) => {
        const end = (shinyTiers[i + 1]?.misses ?? shinyLimit + 1) - 1;
        const current = tier.rate === rate;
        return (
          <div
            key={tier.misses}
            className="mv-row mv-tier"
            aria-current={current ? "step" : undefined}
          >
            <b>
              {tier.misses === end
                ? t("singleMiss", { n: tier.misses })
                : t("range", { from: tier.misses, to: end })}
            </b>
            <strong>{fmt.number(tier.rate / 100, { style: "percent" })}</strong>
          </div>
        );
      })}
      <p>{t("otherEditions")}</p>
    </>
  );
}
export function ShinyMeter({
  rate,
  children,
  legendary,
  ended,
  open
}: {
  rate: number;
  children: ReactNode;
  legendary: boolean;
  ended: boolean;
  open: () => void;
}) {
  const t = useTranslations("mysteryV2");
  const active = legendary && !ended;

  const fmt = useFormatter();
  if (!active) {
    return (
      <button
        type="button"
        className="mv-box mv-shiny-preview"
        aria-haspopup="dialog"
        onClick={open}
      >
        <Icon name="spark" size={19} />
        <span>{t("nextLegendary")}</span>
        <b>{fmt.number(rate / 100, { style: "percent" })}</b>
        <Icon name="info" size={16} />
      </button>
    );
  }
  return (
    <section className="mv-box mv-pity" aria-live="polite">
      <div className="mv-meter-title">
        <Icon name="spark" size={22} />
        <b>{t("thisLegendary")}</b>
        <button className="mv-info" onClick={open} aria-label={t("pity")}>
          <Icon name="info" size={17} />
        </button>
      </div>
      <p>{children}</p>
      <ol className="mv-shiny-rates" aria-label={t("pity")}>
        {shinyTiers.map(tier => (
          <li
            key={tier.rate}
            aria-current={rate === tier.rate ? "step" : undefined}
          >
            {fmt.number(tier.rate / 100, { style: "percent" })}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function RateDetails({
  rates,
  edition
}: {
  rates: MysteryRates;
  edition: Edition;
}) {
  const t = useTranslations("mysteryV2");
  const fmt = useFormatter();
  const percent = (n: number) =>
    fmt.number(n / 100, { style: "percent", maximumFractionDigits: 4 });
  const { lr, ssr, sr, r, baseLr, secondWind, shiny, minimum, special } = rates;
  if (edition === "legendary") {
    return (
      <>
        <p>{t("guaranteed")}</p>
        <div className="mv-row mv-tier">
          <b>{t("shinyLR")}</b>
          <strong>{percent(shiny)}</strong>
        </div>
        <p>{t("legendaryOdds")}</p>
        <p>{t("shinyRule")}</p>
      </>
    );
  }
  return (
    <>
      <p>
        {t("minimum", { rarity: minimum })} · {t("finalRates")}
      </p>
      <dl className="mv-distribution">
        {Object.entries({ LR: lr, SSR: ssr, SR: sr, R: r }).map(
          ([rarity, chance]) => (
            <div key={rarity} data-rarity={rarity}>
              <dt>{rarity}</dt>
              <dd>{percent(chance)}</dd>
            </div>
          )
        )}
      </dl>
      {special ? (
        <p>{t("specialRule")}</p>
      ) : edition === "classic" ? (
        <div className="mv-wind-info">
          <b>
            <Icon name="bolt" />
            {t("secondWind")}
          </b>
          <p>{t("windRules")}</p>
          <p>
            {secondWind
              ? t("windHere", {
                  chance: percent(secondWind),
                  initial: percent(baseLr),
                  final: percent(lr)
                })
              : t("windTiers")}
          </p>
        </div>
      ) : (
        <p>{t("premiumRates")}</p>
      )}
      <p>{t("shinyRule")}</p>
      {rates.doubleChoice && (
        <p>
          {t("bonus")} {t("choiceRules")}
        </p>
      )}
    </>
  );
}

export function Milestones({
  avatars,
  count,
  edition,
  show
}: {
  avatars?: ReactNode;
  count: number;
  edition: Edition;
  show: (topic: GuideTopic | "chance") => void;
}) {
  const t = useTranslations("mysteryV2");
  const fmt = useFormatter();
  const tiers = lrTiers.slice(1);
  const activeWind = windTiers.filter(tier => count >= tier.players).at(-1);
  const goals = tiers.map(tier => tier.players);
  const next = goals.find(n => n > count);
  const current = next ? goals.indexOf(next) : goals.length;
  const previous = goals[current - 1] ?? 0;
  const progress = next
    ? Math.max(0, current - 1 + (count - previous) / (next - previous))
    : goals.length - 1;
  return (
    <section className="mv-box mv-community">
      <div className="mv-row">
        <h2>
          <Icon name="group" size={22} />
          {t("community")}
          <button
            className="mv-info"
            onClick={() => show("details")}
            aria-label={t("details")}
          >
            <Icon name="info" size={17} />
          </button>
        </h2>
        <div className="mv-crowd">
          {avatars}
          {t("participants", { n: count })}
        </div>
      </div>
      {edition !== "legendary" && (
        <div
          className="mv-track"
          role="list"
          style={{ "--goal-count": goals.length } as CSSProperties}
        >
          <div className="mv-line">
            <i style={{ width: (100 * progress) / (goals.length - 1) + "%" }} />
          </div>
          {tiers.map(({ players: goal, ...rates }) => (
            <div
              role="listitem"
              key={goal}
              className={
                "mv-node " +
                (goal <= count ? "mv-past" : goal === next ? "mv-next" : "")
              }
            >
              <span className="mv-marker">
                <Icon
                  name={
                    goal <= count ? "check" : goal === next ? "spark" : "lock"
                  }
                  size={goal === next ? 20 : 17}
                />
              </span>
              <b>
                {t("lrGoal", {
                  lr: fmt.number(rates[edition] / 100, {
                    style: "percent",
                    maximumFractionDigits: 2
                  })
                })}
              </b>
              <small>
                <Icon name="group" size={13} />
                {goal}
              </small>
              <span className="sr-only">
                {goal <= count ? t("unlocked") : t("locked")}
              </span>
            </div>
          ))}
        </div>
      )}
      {edition === "classic" && count < specialThreshold && (
        <button
          type="button"
          className="mv-wind-steps"
          aria-haspopup="dialog"
          onClick={() => show("chance")}
        >
          <span>
            <Icon name="bolt" size={17} />
            {t("secondWind")} <Icon name="info" size={15} />
          </span>
          {windTiers.map(tier => (
            <span
              key={tier.players}
              aria-current={activeWind === tier ? "step" : undefined}
            >
              <Icon name="group" size={14} />
              <span className="sr-only">
                {t("participants", { n: tier.players })}
              </span>
              <span aria-hidden="true">{tier.players}</span>
              <Icon name="arrow" size={14} />
              <b>{fmt.number(tier.secondWind / 100, { style: "percent" })}</b>
            </span>
          ))}
        </button>
      )}
      <BonusShowcase
        count={count}
        showCards={() => show("special")}
        showChoice={() => show("double")}
      />
    </section>
  );
}
