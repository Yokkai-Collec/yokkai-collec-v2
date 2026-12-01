import Image from "next/image";
import { useTranslations } from "next-intl";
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

export function ChristmasEventArtwork({
  compact = false
}: {
  compact?: boolean;
}) {
  return (
    <>
      <Image
        className="yk-christmas-banner-tree"
        src="/assets/events/christmas/community-tree.webp"
        alt=""
        width={700}
        height={850}
        sizes={
          compact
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
        sizes={compact ? "32px" : "(min-width: 1000px) 92px, 15vw"}
      />
    </>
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
