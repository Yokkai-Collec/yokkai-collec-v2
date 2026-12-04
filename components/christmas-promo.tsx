import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { YokaiCard } from "@/components/yokai-card";
import christmasCards from "@/data/christmas-cards.json";
import type { Card } from "@/lib/data/cards";
import {
  EventBannerArt,
  EventBannerArrow,
  EventBannerClockIcon,
  EventBannerCountdown,
  EventBannerFrame
} from "@/components/event-banner";
import {
  CHRISTMAS_BOOSTER_FILTER,
  CHRISTMAS_BOOSTER_IMAGE
} from "@/lib/ui/booster-opening-document";

const christmasHomeCards = (christmasCards as Card[]).filter(card =>
  ["christmas-asta", "christmas-karina", "christmas-shanks"].includes(card.id)
);

function ChristmasEventArtwork({ home = false }: { home?: boolean }) {
  return (
    <>
      <Image
        className="yk-christmas-banner-tree"
        src="/assets/events/christmas/community-tree.webp"
        alt=""
        width={700}
        height={850}
        sizes={
          home
            ? "(min-width: 640px) 48px, 28px"
            : "(min-width: 1000px) 240px, 32vw"
        }
      />
      <Image
        className="yk-christmas-banner-booster"
        src={CHRISTMAS_BOOSTER_IMAGE}
        style={{ filter: CHRISTMAS_BOOSTER_FILTER }}
        alt=""
        width={941}
        height={1672}
        sizes={home ? "24px" : "(min-width: 1000px) 92px, 15vw"}
      />
    </>
  );
}

export function ChristmasHomeBanner({
  status,
  deadline,
  now
}: {
  status?: "upcoming" | "live" | "ended";
  deadline?: string;
  now?: number;
}) {
  const t = useTranslations("christmas");
  const events = useTranslations("events");
  return (
    <Link
      href="/boosters#christmas"
      className="yk-home-sunset-banner"
      data-pack-theme="christmas"
    >
      <span className="yk-home-christmas-art" aria-hidden="true">
        <ChristmasEventArtwork home />
      </span>
      <span className="yk-home-sunset-copy">
        <strong>{t("title")}</strong>
        <span>{t("hubDescription")}</span>
      </span>
      <div className="yk-home-christmas-cards" aria-hidden="true">
        {christmasHomeCards.map(card => (
          <YokaiCard
            key={card.id}
            {...card}
            animated={false}
            christmasMotion="grid"
            imageSizes="(min-width: 900px) 124px, 86px"
          />
        ))}
      </div>
      <span className="yk-home-christmas-details">
        <span className="yk-home-sunset-action">{t("homeOpen")}</span>
        {deadline && status && status !== "ended" && (
          <span className="yk-home-sunset-time">
            <span className="sr-only">
              {status === "upcoming" ? t("startsIn") : events("endsIn")}
            </span>
            <EventBannerClockIcon />
            <EventBannerCountdown end={deadline} now={now} />
          </span>
        )}
      </span>
      <EventBannerArrow />
    </Link>
  );
}

export function ChristmasEventHubCard({
  status,
  deadline,
  now
}: {
  status?: "upcoming" | "live" | "ended";
  deadline?: string;
  now?: number;
}) {
  const t = useTranslations("christmas");
  const events = useTranslations("events");

  return (
    <li className="yk-event-card" data-event="christmas">
      <EventBannerFrame href="/events/christmas" label={t("title")}>
        <div className="yk-event-banner-content">
          <span className="yk-event-frequency">{t("limitedEvent")}</span>
          <h3>{t("title")}</h3>
          <p className="yk-event-description">{t("hubDescription")}</p>
        </div>
        <EventBannerArt kind="christmas">
          <ChristmasEventArtwork />
        </EventBannerArt>
        <div className="yk-event-banner-footer">
          <span className="yk-event-status" data-status={status}>
            {events(status ?? "loadingShort")}
          </span>
          {deadline && status && status !== "ended" && (
            <>
              <span className="yk-event-banner-separator" aria-hidden="true" />
              <span className="yk-event-banner-time">
                <EventBannerClockIcon />
                <EventBannerCountdown end={deadline} now={now} />
              </span>
            </>
          )}
          <EventBannerArrow />
        </div>
      </EventBannerFrame>
    </li>
  );
}
