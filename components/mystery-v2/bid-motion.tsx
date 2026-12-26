import { useEffect, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { AuctionPresentation } from "@/components/community-views";
import { MemberStar } from "@/components/loyalty";
import { AuctionPlayerLink } from "@/components/auction-player-link";
import { Icon } from "./art";
import { Gold } from "./ui";
import styles from "./bid-motion.module.css";

type BidStatus = AuctionPresentation["status"];
export type AuctionClock = {
  seconds: number;
  text: string;
  sudden: boolean;
  now: number;
};

export function AuctionTimer({ clock }: { clock: AuctionClock }) {
  const t = useTranslations("mysteryV2");
  return (
    <div
      className={`mv-count ${styles.clock}`}
      role="timer"
      aria-label={t(clock.sudden ? "finale.untilEnd" : "ends")}
      data-urgency={
        clock.seconds <= 60
          ? "final"
          : clock.seconds <= 300
            ? "soon"
            : undefined
      }
    >
      <span>
        <Icon name={clock.sudden ? "flame" : "clock"} size={14} />
        {t(clock.sudden ? "finale.sudden" : "ends")}
      </span>
      <b>{clock.text}</b>
    </div>
  );
}

type Bidder = Pick<
  NonNullable<AuctionPresentation["history"]>[number],
  "name" | "proMonths" | "proStreak" | "proBadgeMonth" | "proBadgeOverride"
>;

export function BidderName({
  label,
  bidder
}: {
  label: string;
  bidder?: Bidder;
}) {
  return (
    <span className={styles.bidder}>
      <AuctionPlayerLink pseudo={bidder?.name}>{label}</AuctionPlayerLink>
      {bidder?.proMonths != null && (
        <MemberStar
          name={bidder.name}
          age={bidder.proMonths}
          streak={bidder.proStreak ?? 0}
          badgeMonth={bidder.proBadgeMonth}
          badgeOverride={bidder.proBadgeOverride === true}
        />
      )}
    </span>
  );
}

function OutbidNotice({ status }: { status: BidStatus }) {
  const t = useTranslations("mysteryV2");
  const [previous, setPrevious] = useState(status);
  const [visible, setVisible] = useState(false);
  if (status !== previous) {
    setPrevious(status);
    setVisible(previous === "leading" && status === "outbid");
  }
  useEffect(() => {
    if (!visible) return;
    const timer = window.setTimeout(() => setVisible(false), 5000);
    return () => window.clearTimeout(timer);
  }, [visible]);
  return (
    <span className={styles.notice} role="status">
      {visible && t("outbidNotice")}
    </span>
  );
}

export function BidSummary({
  amount,
  leader,
  bidder,
  avatar,
  status,
  ended
}: {
  amount: number;
  leader: string;
  bidder?: Bidder;
  avatar: ReactNode;
  status: BidStatus;
  ended: boolean;
}) {
  const [initialAmount] = useState(amount);
  return (
    <div
      className={`mv-row mv-high ${styles.summary}`}
      data-long-amount={amount >= 100_000 || undefined}
    >
      <div className={`mv-leader ${styles.leader}`}>
        {avatar && (
          <span className={styles.avatar}>
            <AuctionPlayerLink pseudo={bidder?.name} avatar>
              {avatar}
            </AuctionPlayerLink>
            <Icon name="crown" size={15} />
          </span>
        )}
        <div className={styles.offer}>
          <BidderName label={leader} bidder={bidder} />
          <div
            key={amount}
            className={
              !ended && amount > initialAmount ? styles.raise : undefined
            }
          >
            <Gold amount={amount} />
          </div>
        </div>
      </div>
      {!ended && <OutbidNotice status={status} />}
    </div>
  );
}
