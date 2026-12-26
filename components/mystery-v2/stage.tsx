import type { ReactNode, Ref } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { MysteryCardBack } from "@/components/event-scene";
import {
  choiceThreshold,
  lrTiers,
  windTiers,
  specialThreshold,
  type FinalePhase,
  type Edition,
  type MysteryRates,
  type SecondWindFrom
} from "@/lib/ui/mystery-v2-rules";
import { Icon, Orbit } from "./art";
import { AuctionTimer, type AuctionClock } from "./bid-motion";
import type { GuideTopic } from "./guide";
import { SecondWind } from "./second-wind";
import { Finale } from "./finale";
import { StageEffects } from "./stage-effects";

type StageProps = {
  panelRef?: Ref<HTMLElement>;
  edition: Edition;
  count: number;
  clock?: AuctionClock;
  phase: FinalePhase;
  joined: boolean;
  rates: MysteryRates;
  secondWindFrom: SecondWindFrom;
  show: (popup: GuideTopic | "chance") => void;
  result: ReactNode;
  children: ReactNode;
};

function NextGoal({
  edition,
  count,
  rates,
  show
}: Pick<StageProps, "edition" | "count" | "rates" | "show">) {
  const t = useTranslations("mysteryV2");
  const fmt = useFormatter();
  const next =
    edition === "legendary"
      ? undefined
      : lrTiers.find(tier => tier.players > count);
  const target =
    next?.players ??
    (count < choiceThreshold ? choiceThreshold : specialThreshold);
  const done = count >= specialThreshold;
  const percent = (n: number) =>
    fmt.number(n / 100, { style: "percent", maximumFractionDigits: 2 });
  return (
    <button
      type="button"
      className="mv-next-goal"
      aria-haspopup="dialog"
      onClick={() =>
        show(
          next ? "details" : target === specialThreshold ? "special" : "double"
        )
      }
    >
      <span className="mv-goal-count">
        <Icon name="group" size={16} />
        {done ? (
          t("participants", { n: count })
        ) : (
          <>
            <span aria-hidden="true">
              {t("bonusProgress", { count, goal: target })}
            </span>
            <span className="sr-only">
              {t("progressTo", { count, goal: target })}
            </span>
          </>
        )}
      </span>
      <span className="mv-goal-reward" aria-live="polite">
        {!done && <span>{t("more", { n: target - count })}</span>}
        {next && edition !== "legendary" ? (
          <b>
            LR {percent(rates.lr)} <Icon name="arrow" size={15} />
            <strong>{percent(next[edition])}</strong>
          </b>
        ) : (
          <strong>
            <Icon
              name={
                done
                  ? "check"
                  : target === choiceThreshold
                    ? "cards"
                    : "diamond"
              }
              size={16}
            />
            {t(
              done
                ? "specialUnlocked"
                : target === choiceThreshold
                  ? "goal75"
                  : "specialGoal"
            )}
          </strong>
        )}
      </span>
      <span className="mv-goal-bar" aria-hidden="true">
        <i style={{ width: Math.min(100, (100 * count) / target) + "%" }} />
      </span>
    </button>
  );
}

export function AuctionStage({
  panelRef,
  edition,
  count,
  clock,
  phase,
  joined,
  rates,
  show,
  result,
  secondWindFrom,
  children
}: StageProps) {
  const t = useTranslations("mysteryV2");
  const fmt = useFormatter();
  const { lr, shiny, doubleChoice, secondWind } = rates;
  const ended = !clock;
  const seconds = clock?.seconds ?? 0;
  const legendary = edition === "legendary";
  const base = legendary ? 100 : lrTiers[0][edition];
  const percent = (n: number) =>
    fmt.number(n / 100, { style: "percent", maximumFractionDigits: 2 });
  const currentRate = percent(legendary ? shiny : lr);

  return (
    <section
      ref={panelRef}
      className={
        "mv-stage mv-box mv-" + edition + (ended ? " mv-finished" : "")
      }
      data-upgraded={(ended && !!secondWindFrom) || undefined}
      data-final-minute={(!ended && seconds > 0 && seconds <= 60) || undefined}
    >
      <div className="mv-stage-head">
        <div>
          <button
            className="mv-edition"
            aria-haspopup="dialog"
            onClick={() => show("rules")}
          >
            <Icon
              name={
                legendary
                  ? "crown"
                  : edition === "premium"
                    ? "diamond"
                    : "spark"
              }
              size={19}
            />
            {t(edition)}
            <Icon name="info" size={15} />
          </button>
          {!ended && edition === "classic" && !rates.special && (
            <button
              type="button"
              className="mv-wind-tag"
              data-active={secondWind > 0}
              onClick={() => show("chance")}
              aria-haspopup="dialog"
            >
              <Icon name={secondWind ? "bolt" : "lock"} size={14} />
              {t("secondWind")}
              <b>
                {secondWind
                  ? percent(secondWind)
                  : t("windAt", { count: windTiers[0].players })}
              </b>
            </button>
          )}
          {ended && secondWindFrom && (
            <span className="mv-wind-tag" data-active="true">
              <Icon name="bolt" size={14} />
              {t("secondWind")} · {secondWindFrom}
            </span>
          )}
        </div>
        {clock && phase !== "ended" && <AuctionTimer clock={clock} />}
        <button
          className="mv-chance"
          aria-live="polite"
          aria-atomic="true"
          aria-haspopup="dialog"
          onClick={() => show("chance")}
        >
          <span>
            {t(legendary ? (ended ? "drawRate" : "shinyLR") : "lr")}
            <Icon name="info" size={13} />
          </span>
          <strong key={currentRate}>{currentRate}</strong>
          {lr > base && (
            <small>
              {secondWind
                ? t("windIncluded")
                : rates.special
                  ? t("minimum", { rarity: rates.minimum })
                  : t("lrBreakdown", {
                      base: percent(base),
                      points: lr - base
                    })}
            </small>
          )}
        </button>
      </div>
      <div className="mv-art">
        <Orbit />
        {!ended && <StageEffects edition={edition} />}
        <div className="mv-floor" />
        {ended ? (
          secondWindFrom ? (
            <SecondWind from={secondWindFrom}>{result}</SecondWind>
          ) : (
            result
          )
        ) : (
          <div
            className={"mv-card" + (doubleChoice ? " mv-double" : "")}
            key={edition}
          >
            {doubleChoice && (
              <div className="mv-second">
                <MysteryCardBack />
              </div>
            )}
            <div className="mv-first">
              <MysteryCardBack />
            </div>
          </div>
        )}
      </div>
      {ended ? (
        children
      ) : (
        <div className="mv-stage-footer">
          {phase === "open" ? (
            <NextGoal
              edition={edition}
              count={count}
              rates={rates}
              show={show}
            />
          ) : phase === "ended" ? (
            <div className="mv-result" role="status">
              {t("finale.checking")}
            </div>
          ) : (
            <Finale
              phase={phase}
              count={count}
              seconds={seconds}
              joined={joined}
            />
          )}
          {children}
        </div>
      )}
    </section>
  );
}
