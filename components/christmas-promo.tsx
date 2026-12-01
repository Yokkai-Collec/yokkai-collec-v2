import Image from "next/image";
import Link from "next/link";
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
import "@/styles/christmas.css";

export function ChristmasPromo() {
  const t = useTranslations("christmas");
  if (process.env.NEXT_PUBLIC_CHRISTMAS_PREVIEW !== "true") return null;
  return (
    <Link href="/boosters#christmas" className="yk-christmas-promo">
      <div>
        <strong>{t("title")}</strong>
        <p>{t("description")}</p>
        <span className="yk-christmas-text-link">
          {t("packTitle")} <span aria-hidden="true">↗</span>
        </span>
      </div>
      <Image
        src={CHRISTMAS_BOOSTER_IMAGE}
        style={{ filter: CHRISTMAS_BOOSTER_FILTER }}
        alt=""
        width={45}
        height={88}
        unoptimized
      />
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
          <Image
            className="yk-christmas-banner-tree"
            src="/assets/events/christmas/community-tree.webp"
            alt=""
            width={700}
            height={850}
            sizes="(min-width: 1000px) 240px, 32vw"
          />
          <Image
            className="yk-christmas-banner-booster"
            src={CHRISTMAS_BOOSTER_IMAGE}
            style={{ filter: CHRISTMAS_BOOSTER_FILTER }}
            alt=""
            width={941}
            height={1672}
            sizes="(min-width: 1000px) 92px, 15vw"
          />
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
