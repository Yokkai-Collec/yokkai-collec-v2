"use client";
import { useState } from "react";
import Link from "next/link";
import { useTranslations, useFormatter } from "next-intl";
import type { AuctionPresentation } from "@/components/community-views";
import type { AuctionChatAdapter } from "@/components/auction-chat-panel";
import { AuctionRoom } from "@/components/auction-player-link";
import {
  MysteryNextEdition,
  MysteryCardBack
} from "@/components/mystery-auction";
import { EditionLabel } from "@/components/mystery-edition";
import { YokaiCard } from "@/components/yokai-card";
import type { MysteryRound } from "@/lib/data/mystery-v2";
import {
  AuctionGuide,
  GuideButton,
  isGuideTopic,
  type GuideTopic
} from "./guide";
import { AuctionStage } from "@/components/mystery-v2/stage";
import { Icon } from "./art";
import { clues, finalePhase, time } from "@/lib/ui/mystery-v2-rules";
import { SpectatorNotice } from "./finale";
import {
  AuctionClues,
  Dialog,
  Milestones,
  RateDetails,
  ShinyDetails,
  ShinyHint,
  ShinyMeter
} from "./ui";
import { Offers } from "./bids";
import { AuctionPanels, ParticipantAvatars } from "./auction-panels";
import styles from "./auction-room.module.css";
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
  const [popup, show] = useState<GuideTopic | "pity" | "chance">();
  const { edition, rates, participants, options, chosen, deadline } = round;
  const { shiny } = rates;
  const legendary = edition === "legendary";
  const mine = auction.status === "won";
  const sold = auction.serverStatus === "sold";
  // A final bid can move the deadline before the next auction refresh.
  // Keep the back visible until the server confirms the result.
  const ended = auction.serverStatus !== "active";
  const extended =
    Date.parse(auction.endsAt ?? "") > Date.parse(round.scheduledEndsAt);
  const phase = finalePhase(auction.remainingSeconds, extended);
  const joined = auction.status === "leading" || auction.status === "outbid";
  const spectator = !joined && (phase === "locked" || phase === "sudden");
  const deciding =
    sold && options != null && chosen == null && deadline != null;
  const resolved = sold && !auction.mysteryHidden;
  const meter = legendary && !ended ? shiny : round.nextShiny;
  const misses =
    legendary && !ended ? round.shinyMisses : round.nextShinyMisses;
  const history = auction.history ?? [];
  const seconds = auction.remainingSeconds;
  const clock = ended
    ? undefined
    : {
        seconds,
        text: auction.remaining,
        sudden: phase === "sudden",
        now:
          Date.parse(auction.endsAt ?? round.scheduledEndsAt) - seconds * 1000
      };
  const waitForClue = (at: number) =>
    !extended && seconds > at
      ? t("in", { time: time(seconds - at) })
      : undefined;
  const drawnShiny = options?.[0].shiny ?? auction.card.shiny;

  return (
    <AuctionRoom className="mv-root mv-player" adapter={chatAdapter?.preview}>
      <div className={`mv-main ${styles.main}`}>
        <header className="mv-title">
          <div className="yk-mystery-event-intro">
            <p className="yk-mystery-event-eyebrow">
              <Icon name="cards" size={16} />
              {event("dailySchedule")}
            </p>
            <div className="mv-heading">
              <h1>{event("title")}</h1>
              <GuideButton open={() => show("rules")} />
              <Link
                href="/events"
                className={"yk-mystery-event-back " + styles.back}
                aria-label={event("backToEvents")}
              >
                <span aria-hidden="true">←</span>{" "}
                <span>{event("backToEvents")}</span>
              </Link>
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
          {misses != null ? (
            <ShinyHint misses={misses} active={legendary && !ended} />
          ) : meter === 100 ? (
            t(legendary && !ended ? "guaranteeNow" : "guaranteeNext")
          ) : (
            t("meterHint", {
              rate: fmt.number(meter / 100, { style: "percent" })
            })
          )}
        </ShinyMeter>
        <div key={auction.id} className={`mv-grid ${styles.room}`}>
          <AuctionStage
            secondWindFrom={
              sold && (options || resolved) ? round.secondWindFrom : null
            }
            edition={edition}
            count={participants}
            rates={rates}
            clock={clock}
            phase={phase}
            joined={joined}
            show={show}
            result={
              sold && options && deadline ? (
                <ChoiceCards
                  id={auction.id}
                  mine={mine}
                  deadline={deadline}
                  clockOffset={round.clockOffset}
                  options={options}
                  chosen={chosen}
                  special={rates.special}
                  onResolved={onChoice}
                />
              ) : (
                <div key={String(resolved)} className="mv-card">
                  <div className="mv-first">
                    {resolved ? (
                      <YokaiCard {...auction.card} imageLoading="eager" />
                    ) : (
                      <MysteryCardBack />
                    )}
                  </div>
                </div>
              )
            }
          >
            {ended ? (
              <Outcome auction={auction} round={round} />
            ) : (
              <AuctionClues
                category={round.category}
                license={round.license}
                categoryWait={waitForClue(clues[0])}
                licenseWait={waitForClue(clues[1])}
                extended={extended}
              />
            )}
          </AuctionStage>
          <AuctionPanels
            auctionId={auction.id}
            winner={auction.winner}
            amount={auction.amount}
            history={history}
            status={auction.status}
            bidCount={auction.bids}
            spectator={spectator}
            chatAdapter={chatAdapter}
            liveLabel={event("liveEvent")}
            clock={clock}
          >
            {ended ? (
              <div className="mv-bid">
                {legendary && sold && (
                  <p className="mv-settled">
                    {t(drawnShiny ? "resetShiny" : "advanceShiny", {
                      rate: fmt.number(meter / 100, { style: "percent" })
                    })}
                  </p>
                )}
                {deciding && (
                  <Deadline
                    deadline={deadline}
                    clockOffset={round.clockOffset}
                    mine={mine}
                  />
                )}
                {resolved && rates.special && auction.endsAt && (
                  <EditionLabel
                    origin={{ closedAt: auction.endsAt, participants }}
                  />
                )}
                {resolved && mine && (
                  <Link className="mv-outline mv-view-copy" href="/collection">
                    <Icon name="diamond" size={18} />
                    {t("viewCopy")}
                    <Icon name="right" size={15} />
                  </Link>
                )}
              </div>
            ) : (
              phase !== "ended" &&
              (spectator ? (
                <SpectatorNotice />
              ) : (
                <Offers auction={auction} onBid={onBid} />
              ))
            )}
          </AuctionPanels>
        </div>
        <Milestones
          avatars={<ParticipantAvatars bids={history} />}
          count={participants}
          edition={edition}
          show={show}
        />
        <History key={String(resolved) + awards} />
      </div>
      {isGuideTopic(popup) && (
        <AuctionGuide
          edition={edition}
          count={participants}
          initialTopic={popup}
          close={() => show(undefined)}
        />
      )}
      {popup && !isGuideTopic(popup) && (
        <Dialog title={t(popup)} close={() => show(undefined)}>
          {popup === "chance" ? (
            <RateDetails edition={edition} rates={rates} />
          ) : (
            <>
              <p>{t("shinyRule")}</p>
              <ShinyDetails rate={meter} />
            </>
          )}
        </Dialog>
      )}
    </AuctionRoom>
  );
}
