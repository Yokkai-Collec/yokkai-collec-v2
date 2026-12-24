"use client";
import { useState } from "react";
import Link from "next/link";
import { useTranslations, useFormatter } from "next-intl";
import type { AuctionPresentation } from "@/components/community-views";
import type { AuctionChatAdapter } from "@/components/auction-chat-panel";
import {
  MysteryNextEdition,
  MysteryCardBack
} from "@/components/mystery-auction";
import { YokaiCard } from "@/components/yokai-card";
import type { MysteryRound } from "@/lib/data/mystery-v2";
import {
  goals,
  bonusGoals,
  choiceThreshold,
  specialThreshold,
  lrTiers,
  editions,
  frequencies
} from "@/lib/ui/mystery-v2-rules";
import { Icon, Orbit } from "./art";
import { Dialog, Gold, Milestones, ShinyMeter } from "./ui";
import { Bids, Offers } from "./bids";
import { Discussion } from "./discussion";
import { ChoiceCards, Deadline, PendingChoices } from "./choice";
import { History } from "./history";
import "@/styles/mystery-v2.css";

type Props = {
  auction: AuctionPresentation;
  round: MysteryRound;
  onBid?: (amount: number) => Promise<void>;
  onChoice?: () => Promise<void>;
  chatAdapter?: AuctionChatAdapter;
};

function Outcome({
  auction,
  round
}: {
  auction: AuctionPresentation;
  round: MysteryRound;
}) {
  const t = useTranslations("mysteryV2");
  const event = useTranslations("mysteryAuction");
  const { options, chosen, automatic } = round;
  const mine = auction.status === "won";
  const name = auction.winner || auction.buyer || t("winner");
  if (auction.serverStatus !== "sold")
    return (
      <div className="mv-result" role="status">
        {auction.serverStatus === "expired" ? t("noAward") : event("revealing")}
      </div>
    );
  const card =
    chosen != null && options ? options[chosen].name : auction.card.name;
  return (
    <div className="mv-result mv-outcome" role="status">
      <b>
        <Icon name="crown" size={19} />
        {t(mine ? "youWon" : "won", { name })}
      </b>
      <small>
        {!options
          ? event("revealed", { name: card })
          : chosen == null
            ? t(mine ? "chooseOne" : "waitingFor", { name })
            : t(automatic ? "autoKept" : mine ? "myPick" : "theirPick", {
                name,
                card
              })}
      </small>
    </div>
  );
}

export default function MysteryV2View({
  auction,
  round,
  onBid,
  onChoice,
  chatAdapter
}: Props) {
  const t = useTranslations("mysteryV2");
  const event = useTranslations("mysteryAuction");
  const fmt = useFormatter();
  const [awards, setAwards] = useState(0);
  const [popup, show] = useState<"rules" | "pity" | "chance" | "details">();
  const { edition, rates, participants, options, chosen, deadline } = round;
  const { lr, minimum, shiny, doubleChoice } = rates;
  const legendary = edition === "legendary";
  const mine = auction.status === "won";
  const sold = auction.serverStatus === "sold";
  const ended = !!auction.finished;
  const deciding =
    sold && options != null && chosen == null && deadline != null;
  const resolved = sold && !auction.mysteryHidden;
  const meter = legendary && !ended ? shiny : round.nextShiny;
  const percent = (n: number) =>
    fmt.number(n / 100, { style: "percent", maximumFractionDigits: 2 });
  const currentRate = percent(legendary ? shiny : lr);
  const base = legendary ? 100 : lrTiers[0][edition];
  const milestones = legendary ? bonusGoals : goals;
  const leader =
    auction.winner ?? auction.history?.[0]?.name ?? event("noBids");
  function label(n: number) {
    if (n === choiceThreshold) return t("goal75");
    if (n === specialThreshold)
      return t(legendary ? "specialGoal" : "specialSsrGoal");
    const tier = lrTiers.find(tier => tier.players === n);
    return tier && edition !== "legendary"
      ? t("lrGoal", { lr: percent(tier[edition]) })
      : "";
  }
  const clues = [
    [t("category"), round.category, t("stage0"), "layers"],
    [t("license"), round.license, t("stage1"), "book"],
    [
      t("rarity"),
      legendary
        ? t("guaranteed")
        : auction.remainingSeconds <= 1800 || rates.special
          ? t("minimum", { rarity: minimum })
          : null,
      t("stage2"),
      "spark"
    ]
  ] as const;
  return (
    <div className="mv-root mv-player">
      <div className="mv-main">
        <Link href="/events" className="yk-mystery-event-back">
          ← {event("backToEvents")}
        </Link>
        <header className="mv-title">
          <div className="yk-mystery-event-intro">
            <p className="yk-mystery-event-eyebrow">
              <Icon name="cards" size={16} />
              {event("dailyEvent")}
            </p>
            <div className="mv-heading">
              <h1>{event("title")}</h1>
              <button
                className="mv-info"
                onClick={() => show("rules")}
                aria-label={t("rules")}
              >
                <Icon name="info" />
              </button>
            </div>
          </div>
          {ended &&
            auction.serverStatus !== "active" &&
            !(deciding && mine) && (
              <MysteryNextEdition auctionId={auction.id} />
            )}
        </header>
        <PendingChoices
          exclude={auction.id}
          revision={auction.id}
          onAward={() => setAwards(n => n + 1)}
        />
        <ShinyMeter
          rate={meter}
          legendary={legendary}
          ended={ended}
          open={() => show("pity")}
        >
          {meter === 100
            ? t(legendary && !ended ? "guaranteeNow" : "guaranteeNext")
            : t("meterHint", { rate: percent(meter) })}
        </ShinyMeter>
        <div className="mv-grid">
          <section
            className={
              "mv-stage mv-box mv-" + edition + (ended ? " mv-finished" : "")
            }
          >
            <div className="yk-event-card-foil" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <Orbit />
            <div className="mv-stage-head">
              <div>
                <button className="mv-edition" onClick={() => show("rules")}>
                  <Icon name={legendary ? "crown" : "spark"} size={19} />
                  {t(edition)}
                </button>
                {!legendary && <p>{t("minimum", { rarity: minimum })}</p>}
              </div>
              <button
                className="mv-chance"
                aria-live="polite"
                onClick={() => show("chance")}
              >
                <span>
                  {t(legendary ? (ended ? "drawRate" : "shinyLR") : "lr")}
                  <Icon name="info" size={13} />
                </span>
                <strong key={currentRate}>{currentRate}</strong>
                {lr > base && (
                  <small>
                    {t("lrBreakdown", {
                      base: percent(base),
                      points: lr - base
                    })}
                  </small>
                )}
              </button>
            </div>
            <div className="mv-art">
              <div className="mv-floor" />
              {sold && options && deadline ? (
                <ChoiceCards
                  id={auction.id}
                  mine={mine}
                  deadline={deadline}
                  options={options}
                  chosen={chosen}
                  special={rates.special}
                  onResolved={onChoice}
                />
              ) : (
                <div
                  key={String(resolved)}
                  className={
                    "mv-card" + (!ended && doubleChoice ? " mv-double" : "")
                  }
                >
                  {!ended && doubleChoice && (
                    <div className="mv-second">
                      <MysteryCardBack />
                    </div>
                  )}
                  <div className="mv-first">
                    {resolved ? (
                      <YokaiCard {...auction.card} imageLoading="eager" />
                    ) : (
                      <MysteryCardBack />
                    )}
                  </div>
                </div>
              )}
            </div>
            {ended ? (
              <Outcome auction={auction} round={round} />
            ) : (
              <div className="mv-clues">
                {clues.map(([title, value, when, icon]) => (
                  <div key={title} className={value ? "mv-shown" : ""}>
                    <Icon name={value ? icon : "lock"} size={20} />
                    <div>
                      <span>{title}</span>
                      <b>{value ?? when}</b>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
          <section className="mv-box mv-auction">
            <div className="mv-row mv-head">
              <h2>
                <Icon name="gavel" size={21} />
                {t(sold ? "winner" : "leader")}
              </h2>
              <span className={ended ? "mv-status" : "mv-status mv-live"}>
                <i />
                {ended ? t("done") : event("liveEvent")}
              </span>
            </div>
            <div className="mv-row mv-high">
              <div>
                <Gold amount={auction.amount} />
                <div className="mv-leader">
                  {leader}
                  {!!auction.bids && <Icon name="crown" size={15} />}
                </div>
              </div>
              {!ended && (
                <div className="mv-count">
                  <span>
                    <Icon name="clock" size={14} />
                    {t("ends")}
                  </span>
                  <b>{auction.remaining}</b>
                </div>
              )}
            </div>
            {!ended && <Offers auction={auction} onBid={onBid} />}
            {deciding && <Deadline deadline={deadline} mine={mine} />}
            {resolved && mine && (
              <Link className="mv-outline" href="/collection">
                {t("viewCopy")}
              </Link>
            )}
            <Discussion
              auctionId={auction.id}
              bidCount={auction.bids}
              ended={ended}
              adapter={chatAdapter}
            >
              <Bids auction={auction} />
            </Discussion>
          </section>
        </div>
        <Milestones
          count={participants}
          goals={milestones}
          goalLabel={label}
          open={() => show("details")}
        />
        <History key={String(resolved) + awards} />
      </div>
      {popup && (
        <Dialog title={t(popup)} close={() => show(undefined)}>
          {popup === "rules" && (
            <>
              <p>{t("rules1")}</p>
              <p>{t("rules2")}</p>
              <p>{t("frequency")}</p>
              {editions.map(e => (
                <div key={e} className="mv-row mv-tier">
                  <b>{t(e)}</b>
                  <strong>{percent(frequencies[e])}</strong>
                </div>
              ))}
            </>
          )}
          {popup === "chance" && (
            <>
              <div className="mv-row mv-tier">
                <b>{t("lr")}</b>
                <strong>{percent(lr)}</strong>
              </div>
              <div className="mv-row mv-tier">
                <b>{t(legendary ? "shinyLR" : "ssrChance")}</b>
                <strong>
                  {percent(
                    legendary ? shiny : (1 - lr / 100) * rates.ssrIfNotLr
                  )}
                </strong>
              </div>
            </>
          )}
          {popup === "details" && (
            <>
              <p>{t("progress")}</p>
              {milestones.map(n => (
                <div key={n} className="mv-line-item">
                  <Icon name={participants >= n ? "check" : "lock"} />
                  <b>{label(n)}</b>
                  <small>{t("participants", { n })}</small>
                </div>
              ))}
            </>
          )}
          {popup !== "pity" && (
            <>
              {!legendary && (
                <>
                  <p>{t("rules3")}</p>
                  <p>{t("ssrRule")}</p>
                </>
              )}
              <p>{t("bonus")}</p>
              <p>{t("choiceRules")}</p>
              <p>{t("specialRule")}</p>
            </>
          )}
          <p>{t("shinyRule")}</p>
          {(legendary || popup === "pity") && <p>{t("legendaryOdds")}</p>}
        </Dialog>
      )}
    </div>
  );
}
