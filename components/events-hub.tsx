"use client";
import { useState } from "react";
import Image from "next/image";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { useMysteryAuctionEvent } from "@/components/mystery-auction";
import { YokaiCard } from "@/components/yokai-card";
import { Karas } from "@/components/ui";
import {
  ReferralEventHubCard,
  useReferralEvent
} from "@/components/referral-event";
import {
  EventBannerFrame,
  EventBannerArt,
  EventBannerCountdown,
  EventBannerClockIcon,
  EventBannerArrow,
  EventsEmptyArt
} from "@/components/event-banner";
import {
  BlackMarketHubCard,
  getBlackMarketHubTiming,
  useBlackMarketEvent
} from "@/components/black-market";
import {
  GtaSunsetHubCard,
  useGtaSunsetEvent
} from "@/components/gta-sunset-event";
import {
  ChristmasEventHubCard,
  ChristmasHomeBanner
} from "@/components/christmas-promo";
import { useChristmasEvent } from "@/lib/data/christmas-event";
import {
  christmasEnabled,
  christmasPreview,
  christmasSchedule,
  getChristmasPhase
} from "@/lib/data/christmas-season";
import "@/styles/events.css";

const PendingChoices = dynamic(() =>
  import("@/components/mystery-v2/choice").then(m => m.PendingChoices)
);
const MysteryAnnouncement = dynamic(
  () => import("@/components/mystery-v2/announcement")
);
export function EventsHub({
  home = false,
  viewerId
}: {
  home?: boolean;
  viewerId?: string;
}) {
  const t = useTranslations("events"),
    marketText = useTranslations("blackMarket"),
    tm = useTranslations("mysteryAuction"),
    tr = useTranslations("referralEvent");
  const { event: christmasEvent } = useChristmasEvent(christmasPreview);
  const { event, now, failed } = useMysteryAuctionEvent();
  const schedule = christmasEvent ?? christmasSchedule;
  const christmasStatus = christmasEnabled
    ? getChristmasPhase(now, schedule)
    : undefined;
  const christmasDeadline =
    christmasStatus === "upcoming"
      ? schedule.startsAt
      : christmasStatus === "live"
        ? schedule.endsAt
        : undefined;
  const [filter, setFilter] = useState<"all" | "live" | "upcoming">("all");
  const auction = event?.auction,
    live = auction?.status === "active";
  // The next daily slot can be enabled while a V1 auction is still running.
  const announcement =
    !failed && viewerId && event?.daily && (!live || auction.mysteryV2) ? (
      <MysteryAnnouncement
        key={viewerId}
        viewerId={viewerId}
        auctionId={live ? auction.id : undefined}
        edition={live ? auction.mysteryV2?.edition : undefined}
        count={live ? auction.mysteryV2?.participants : undefined}
      />
    ) : null;
  const pending =
    auction?.status === "sold" &&
    auction.mysteryV2?.options &&
    auction.mysteryV2.chosen == null &&
    auction.mysteryV2.deadline
      ? auction.mysteryV2
      : undefined;
  const pair = pending?.options;
  const status = event ? (live || pending ? "live" : "upcoming") : undefined;
  const visible = home ? !!live : filter === "all" || filter === status;
  const referral = useReferralEvent();
  const blackMarket = useBlackMarketEvent();
  const sunset = useGtaSunsetEvent(!home);
  const blackout = useGtaSunsetEvent(!home, "blackout");
  const blackoutVisible =
    !!blackout.event && (filter === "all" || filter === blackout.status);
  const sunsetListed = !!sunset.event && !sunset.packsExpired;
  const sunsetVisible =
    sunsetListed && (filter === "all" || filter === sunset.status);
  const blackMarketTiming =
    blackMarket.event === undefined
      ? undefined
      : getBlackMarketHubTiming(blackMarket.event, blackMarket.now);
  const blackMarketLive = blackMarketTiming?.status === "live";
  const blackMarketVisible =
    !!blackMarketTiming &&
    (home
      ? blackMarketLive
      : filter === "all" || filter === blackMarketTiming.status);
  const referralStatus = referral.event
    ? referral.now < Date.parse(referral.event.startsAt)
      ? "upcoming"
      : referral.now < Date.parse(referral.event.endsAt)
        ? "live"
        : "ended"
    : undefined;
  const referralVisible =
    !!referral.event &&
    (home
      ? referralStatus === "live"
      : filter === "all" || filter === referralStatus);
  const christmasVisible =
    Boolean(christmasStatus) &&
    (filter === "all" || filter === christmasStatus);
  const deadline = live
    ? auction.endsAt
    : (pending?.deadline ?? event?.nextStartsAt);
  const counts = {
    all:
      1 +
      Number(!!referral.event) +
      Number(!!blackMarketTiming) +
      Number(sunsetListed) +
      Number(!!blackout.event) +
      Number(christmasEnabled),
    live:
      Number(status === "live") +
      Number(referralStatus === "live") +
      Number(blackMarketLive) +
      Number(sunsetListed && sunset.status === "live") +
      Number(blackout.status === "live") +
      Number(christmasStatus === "live"),
    upcoming:
      Number(status === "upcoming") +
      Number(referralStatus === "upcoming") +
      Number(blackMarketTiming?.status === "upcoming") +
      Number(sunsetListed && sunset.status === "upcoming") +
      Number(blackout.status === "upcoming") +
      Number(christmasStatus === "upcoming")
  };
  if (home) {
    const reveal =
      blackMarketTiming?.status === "upcoming" &&
      blackMarketTiming.deadline &&
      blackMarket.now != null &&
      Date.parse(blackMarketTiming.deadline) - blackMarket.now <= 48 * 3600_000
        ? blackMarketTiming.deadline
        : undefined;
    const homeEvents = [
      ...(blackMarketLive
        ? [
            {
              kind: "black-market",
              href: "/black-market",
              title: t("blackMarket"),
              end: blackMarketTiming.deadline,
              clock: blackMarket.now,
              image: "/assets/events/mystery-card.png"
            }
          ]
        : []),
      ...(live && auction
        ? [
            {
              kind: "mystery",
              href: `/market/${auction.id}`,
              title: tm("title"),
              end: auction.endsAt,
              clock: now,
              image: "/assets/events/mystery-card.png"
            }
          ]
        : []),
      ...(referralVisible && referral.event
        ? [
            {
              kind: "referral",
              href: "/referral-event",
              title: tr("title"),
              end: referral.event.endsAt,
              clock: referral.now,
              image: "/assets/events/referral-event.png"
            }
          ]
        : [])
    ];
    return (
      <>
        {announcement}
        {reveal && (
          <Link
            href="/black-market"
            className="yk-home-market-preview"
            data-event="black-market"
          >
            <span className="yk-home-market-info">
              <span className="yk-home-market-date">
                {marketText("sundayHours")}
              </span>
              <strong>{marketText("title")}</strong>
              <span className="yk-home-market-time">
                <EventBannerClockIcon />
                {marketText("opensIn")}
                <EventBannerCountdown end={reveal} now={blackMarket.now} />
              </span>
            </span>
            <span className="yk-home-market-action">
              {marketText("discoverLots")} <span aria-hidden="true">→</span>
            </span>
          </Link>
        )}
        {christmasStatus === "live" && (
          <ChristmasHomeBanner deadline={schedule.endsAt} now={now} />
        )}
        {homeEvents.length > 0 && (
          <section className="yk-home-events-strip" aria-label={t("title")}>
            {homeEvents.map(item => (
              <Link key={item.kind} href={item.href} data-event={item.kind}>
                <span className="yk-home-events-thumb" aria-hidden="true">
                  <Image src={item.image} alt="" fill sizes="72px" />
                </span>
                <span className="yk-home-events-copy">
                  <strong>{item.title}</strong>
                  {item.end && (
                    <span className="yk-home-events-time">
                      <span className="sr-only">{t("endsIn")}</span>
                      <EventBannerClockIcon />
                      <EventBannerCountdown end={item.end} now={item.clock} />
                    </span>
                  )}
                </span>
                <span className="yk-home-events-status" data-status="live">
                  {t("live")}
                </span>
                <EventBannerArrow />
              </Link>
            ))}
          </section>
        )}
      </>
    );
  }
  const hasEvents =
    visible ||
    referralVisible ||
    blackMarketVisible ||
    sunsetVisible ||
    blackoutVisible ||
    christmasVisible;
  return (
    <div className={`yk-events-hub${home ? " yk-home-events" : ""}`}>
      {announcement}
      {!home && (
        <>
          <div className="yk-events-page-light" aria-hidden="true" />
          <header className="yk-events-header">
            <div>
              <p className="eyebrow">{t("overline")}</p>
              <h1 className="yk-title mt-3">{t("title")}</h1>
            </div>
            <div className="yk-events-toolbar">
              <nav className="yk-events-filters" aria-label={t("filters")}>
                {(["all", "live", "upcoming"] as const).map(value => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                  >
                    {t(value)}
                    <span>{counts[value]}</span>
                  </button>
                ))}
              </nav>
            </div>
          </header>
        </>
      )}
      <PendingChoices revision={auction?.id} />
      <section aria-labelledby="events-list-title">
        <h2 id="events-list-title" className="sr-only">
          {t("explore")}
        </h2>
        {hasEvents ? (
          <ul className="yk-events-grid">
            {christmasVisible && christmasStatus && (
              <ChristmasEventHubCard
                status={christmasStatus}
                deadline={christmasDeadline}
                now={now}
              />
            )}
            {visible && (
              <li className="yk-event-card" data-event="mystery">
                <EventBannerFrame
                  href={auction ? `/market/${auction.id}` : undefined}
                  label={
                    pair && auction?.winner
                      ? tm("viewChoices", {
                          name: auction.winner,
                          first: pair[0].name,
                          second: pair[1].name
                        })
                      : t(live ? "join" : "result")
                  }
                >
                  <div className="yk-event-banner-content">
                    <span className="yk-event-frequency">
                      {t("continuousLabel")}
                    </span>
                    <h3>{tm("title")}</h3>
                    <p className="yk-event-description">
                      {pending
                        ? auction?.winner
                          ? tm("pendingWinner", { name: auction.winner })
                          : tm("reveal")
                        : event?.daily
                          ? tm("dailySchedule")
                          : t("bannerMysteryDescription")}
                    </p>
                    {auction?.card ? (
                      <p className="yk-event-reveal">
                        {t("lastReveal", { name: auction.card.name })}
                      </p>
                    ) : (
                      live && (
                        <p className="yk-event-leader">
                          {tm("leader", {
                            name: auction.winner ?? tm("noBids")
                          })}
                        </p>
                      )
                    )}
                    {!event && (
                      <p role="status" className="yk-event-notice">
                        {tm(failed ? "unavailable" : "loading")}
                      </p>
                    )}
                  </div>
                  <Karas
                    amount={auction && (live || pending) ? auction.amount : 50}
                    className="yk-event-banner-price"
                  />
                  <EventBannerArt
                    kind="mystery"
                    secondary={pair ? <YokaiCard {...pair[1]} /> : undefined}
                  >
                    {pair ? (
                      <YokaiCard {...pair[0]} />
                    ) : auction?.card ? (
                      <YokaiCard {...auction.card} />
                    ) : undefined}
                  </EventBannerArt>
                  <div className="yk-event-banner-footer">
                    <span
                      className="yk-event-status"
                      data-status={pending ? "choosing" : status}
                    >
                      {pending
                        ? tm("pendingChoice")
                        : t(status ?? "loadingShort")}
                    </span>
                    <span
                      className="yk-event-banner-separator"
                      aria-hidden="true"
                    />
                    <span className="yk-event-banner-time">
                      <EventBannerClockIcon />
                      <EventBannerCountdown end={deadline} now={now} />
                    </span>
                    <EventBannerArrow />
                  </div>
                </EventBannerFrame>
              </li>
            )}
            {referralVisible && referral.event && (
              <ReferralEventHubCard event={referral.event} now={referral.now} />
            )}
            {blackMarketVisible && (
              <BlackMarketHubCard
                event={blackMarket.event ?? null}
                now={blackMarket.now}
              />
            )}
            {blackoutVisible && blackout.event && blackout.status && (
              <GtaSunsetHubCard
                edition="blackout"
                event={blackout.event}
                now={blackout.now}
                status={blackout.status}
              />
            )}
            {sunsetVisible && sunset.event && sunset.status && (
              <GtaSunsetHubCard
                event={sunset.event}
                now={sunset.now}
                status={sunset.status}
              />
            )}
          </ul>
        ) : (
          <div role="status" className="yk-events-empty">
            <EventsEmptyArt />
            <h3>
              {t(
                event
                  ? filter === "live"
                    ? "noLive"
                    : "noUpcoming"
                  : failed
                    ? "unavailable"
                    : "loading"
              )}
            </h3>
            <p>{t("emptyHint")}</p>
          </div>
        )}
      </section>
      {!home && filter === "all" && hasEvents && (
        <aside className="yk-events-empty yk-events-coming-soon">
          <EventsEmptyArt />
          <h3>{t("moreEventsTitle")}</h3>
          <p>{t("emptyHint")}</p>
        </aside>
      )}
    </div>
  );
}
