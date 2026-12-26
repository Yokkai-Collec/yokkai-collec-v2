import { useState, type ReactNode } from "react";
import Image from "next/image";
import { useFormatter, useTranslations } from "next-intl";
import type { AuctionPresentation } from "@/components/community-views";
import type { AuctionChatAdapter } from "@/components/auction-chat-panel";
import { AuctionPlayerLink } from "@/components/auction-player-link";
import { Icon } from "./art";
import { Dialog, Gold } from "./ui";
import { BidderName, BidSummary, type AuctionClock } from "./bid-motion";
import { AuctionDiscussion } from "./discussion";
import styles from "./auction-room.module.css";

type Bid = NonNullable<AuctionPresentation["history"]>[number];
type Player = Pick<Bid, "name" | "avatarUrl">;

function BidAvatar({ player }: { player: Player }) {
  return player.avatarUrl ? (
    <Image
      alt=""
      width={60}
      height={60}
      className="mv-avatar"
      unoptimized
      src={player.avatarUrl}
    />
  ) : (
    <span aria-hidden="true" className={`mv-avatar ${styles.initial}`}>
      {player.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function ParticipantAvatars({ bids }: { bids: Bid[] }) {
  const players = new Map<string, Player>();
  for (const bid of bids) {
    if (!players.has(bid.name)) players.set(bid.name, bid);
    if (players.size === 3) break;
  }
  return (
    <span aria-hidden="true">
      {Array.from(players.values(), player => (
        <BidAvatar key={player.name} player={player} />
      ))}
    </span>
  );
}

function BidFeed({
  bids,
  leader,
  now
}: {
  bids: Bid[];
  leader?: Bid;
  now?: number;
}) {
  const t = useTranslations("mysteryV2");
  const fmt = useFormatter();
  function age(bid: Bid) {
    if (!bid.createdAt) return bid.time;
    const timestamp = Date.parse(bid.createdAt);
    if (!Number.isFinite(timestamp)) return bid.time;
    if (now == null)
      return fmt.dateTime(timestamp, {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
      });
    const elapsed = Math.floor((now - timestamp) / 1000);
    if (elapsed < 2) return t("now");
    const time =
      elapsed < 60
        ? elapsed + " s"
        : elapsed < 3600
          ? Math.floor(elapsed / 60) + " min"
          : Math.floor(elapsed / 3600) + " h";
    return t("ago", { time });
  }
  return (
    <ol className="mv-feed">
      {bids.map(bid => (
        <li key={bid.id} data-leading={bid === leader || undefined}>
          <AuctionPlayerLink pseudo={bid.name} avatar>
            <BidAvatar player={bid} />
          </AuctionPlayerLink>
          <b className="flex min-w-0 items-center gap-1.5">
            <BidderName label={bid.mine ? t("you") : bid.name} bidder={bid} />
            {bid === leader && <Icon name="crown" size={15} />}
          </b>
          <span>{age(bid)}</span>
          <Gold amount={bid.amount} />
        </li>
      ))}
    </ol>
  );
}

type PanelsProps = {
  auctionId: string;
  amount: number;
  winner?: string;
  history: Bid[];
  bidCount: number;
  status: AuctionPresentation["status"];
  clock?: AuctionClock;
  spectator: boolean;
  liveLabel: string;
  chatAdapter?: AuctionChatAdapter;
  children: ReactNode;
};

// Both rooms share the same bid summary, offer list and expandable chat.
// The caller supplies its own bid form, settlement actions and chat transport.
export function AuctionPanels({
  auctionId,
  amount,
  winner,
  history,
  bidCount,
  status,
  clock,
  spectator,
  liveLabel,
  chatAdapter,
  children
}: PanelsProps) {
  const t = useTranslations("mysteryV2");
  const event = useTranslations("mysteryAuction");
  const [all, setAll] = useState(false);
  const mine = status === "leading" || status === "won";
  const ended = !clock;
  // A just-accepted bid may precede the refreshed public history. After a
  // disqualification the history can also survive without a current leader.
  const latest = history[0];
  const leadingBid =
    winner && latest?.name === winner && latest.amount === amount
      ? latest
      : undefined;
  const bidder =
    leadingBid ??
    (winner ? { name: winner } : mine && latest?.mine ? latest : undefined);
  const label = mine ? t("you") : winner || event("noBids");
  const avatar = bidder && <BidAvatar player={bidder} />;

  return (
    <>
      <section className={`mv-box mv-auction ${styles.bidding}`}>
        <div className="mv-row mv-head">
          <h2>
            <Icon name="gavel" size={21} />
            {t(ended && winner ? "winner" : "leader")}
          </h2>
          <span className={ended ? "mv-status" : "mv-status mv-live"}>
            <i />
            {ended ? t("done") : liveLabel}
          </span>
        </div>
        <BidSummary
          amount={amount}
          leader={label}
          bidder={bidder}
          avatar={avatar}
          status={status}
          ended={ended}
        />
        {children}
        <div className={`mv-recent ${styles.recent}`}>
          <div className="mv-row">
            <h3>
              <Icon name="history" size={17} />
              {t("offers")}
              <span>{bidCount}</span>
            </h3>
            {history.length > 0 && (
              <button
                type="button"
                onClick={() => setAll(true)}
                aria-haspopup="dialog"
              >
                {t("seeAll")}
                <Icon name="right" size={15} />
              </button>
            )}
          </div>
          {history.length ? (
            <BidFeed
              bids={history.slice(0, 3)}
              leader={leadingBid}
              now={clock?.now}
            />
          ) : (
            !bidCount && <p>{event("noBids")}</p>
          )}
        </div>
      </section>
      <AuctionDiscussion
        auctionId={auctionId}
        adapter={chatAdapter}
        spectator={spectator}
        ended={ended}
        bidCount={bidCount}
      >
        {avatar && (
          <AuctionPlayerLink pseudo={bidder?.name} avatar>
            {avatar}
          </AuctionPlayerLink>
        )}
        <b className="min-w-0">
          <BidderName label={label} bidder={bidder} />
        </b>
        <Gold amount={amount} />
        <strong>
          <Icon name={clock?.sudden ? "flame" : "clock"} size={16} />
          {clock?.text ?? t("done")}
        </strong>
      </AuctionDiscussion>
      {all && (
        <Dialog title={t("history")} close={() => setAll(false)}>
          <BidFeed bids={history} leader={leadingBid} now={clock?.now} />
        </Dialog>
      )}
    </>
  );
}
