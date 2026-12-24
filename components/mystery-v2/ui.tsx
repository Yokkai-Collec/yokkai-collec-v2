import { useEffect, useId, useRef, type ReactNode } from "react";
import { useSyncExternalStore, type CSSProperties } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Icon } from "./art";
import {
  choiceThreshold,
  specialThreshold,
  shinyTiers
} from "@/lib/ui/mystery-v2-rules";

export function Dialog({
  title,
  close,
  children
}: {
  title: string;
  close: () => void;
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
      className="mv-dialog"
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
  return (
    <section className="mv-box mv-pity" aria-live="polite">
      <div className="mv-meter-title">
        <Icon name="spark" size={22} />
        <b>{t(active ? "thisLegendary" : "nextLegendary")}</b>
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

function SpecialEdition() {
  const t = useTranslations("mysteryV2");
  return (
    <div className="mv-special-note" role="status">
      <Icon name="diamond" size={28} />
      <div>
        <b>{t("specialUnlocked")}</b>
        <p>{t("specialDescription")}</p>
      </div>
    </div>
  );
}

export function Milestones({
  avatars,
  count,
  goals,
  goalLabel,
  open
}: {
  avatars?: ReactNode;
  count: number;
  goals: readonly number[];
  goalLabel: (threshold: number) => string;
  open: () => void;
}) {
  const t = useTranslations("mysteryV2");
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
          <button className="mv-info" onClick={open} aria-label={t("details")}>
            <Icon name="info" size={17} />
          </button>
        </h2>
        <div className="mv-crowd">
          {avatars}
          {t("participants", { n: count })}
        </div>
      </div>
      <div
        className="mv-track"
        role="list"
        style={{ "--goal-count": goals.length } as CSSProperties}
      >
        <div className="mv-line">
          <i style={{ width: (100 * progress) / (goals.length - 1) + "%" }} />
        </div>
        {goals.map(goal => (
          <div
            role="listitem"
            key={goal}
            className={
              "mv-node " +
              (goal <= count ? "mv-past" : goal === next ? "mv-next" : "")
            }
          >
            <span className="mv-marker">
              {goal === specialThreshold ? (
                <Icon name="diamond" size={21} />
              ) : goal <= count ? (
                <Icon name="check" size={19} />
              ) : goal === next ? (
                <Icon name="spark" size={20} />
              ) : (
                <Icon
                  name={goal === choiceThreshold ? "cards" : "lock"}
                  size={16}
                />
              )}
            </span>
            <b>{goalLabel(goal)}</b>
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
      {next ? (
        <div className="mv-goal-note" aria-live="polite">
          <span>{t("more", { n: next - count })}</span>
          <Icon name="arrow" size={16} />
          <b>{goalLabel(next)}</b>
        </div>
      ) : (
        <SpecialEdition />
      )}
    </section>
  );
}
