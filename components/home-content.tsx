import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import Link from "next/link";
import { YokaiCard } from "@/components/yokai-card";
import { HOME_HERO_CARDS } from "@/lib/home-hero-cards";
import { DISCORD_MARK_PATH } from "@/components/site-footer";
import { ReferralReminder } from "@/components/referral-reminder";
import "@/styles/home.css";

export function HomeHero() {
  const t = useTranslations("homeContent");
  return (
    <section className="yk-home-hero" aria-labelledby="home-title">
      <div className="yk-home-hero-copy">
        <p className="eyebrow">{t("aNewDiscoveryInEveryCard")}</p>
        <h1 id="home-title">
          {t("yourFavorites")}
          <br />
          {t("yourCollection")}
          <br />
          <em>{t("yourNextObsession")}</em>
        </h1>
        <p>
          {t("openPacksAndDiscoverYourNextFavorite")}
          <br />
          {t("collectCardsAndCompleteYourBinders")}
          <br />
          {t("tradeWithFriendsAndSellAtAuction")}
        </p>
      </div>
      <div className="yk-home-ribbon-window" aria-hidden="true">
        <div className="yk-home-ribbon">
          {[0, 1].map(copy => (
            <div className="yk-home-ribbon-set" key={copy}>
              {HOME_HERO_CARDS.map(card => (
                <div className="yk-home-display-card" key={card.id}>
                  <YokaiCard {...card} animated={false} />
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

const guides = [
  {
    href: "/rules",
    title: "theRules",
    description: "startCollecting",
    icon: "M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1Zm0 0v14M5.5 9l3 .4m-3 3 3 .4"
  },
  {
    href: "/rarities",
    title: "raritiesAndShiny",
    description: "chaseCards",
    icon: "m2 9 4-5h12l4 5-10 12L2 9Zm0 0h20M9 4 7 9l5 12 5-12-2-5"
  },
  {
    href: "/info",
    title: "aboutYokkai",
    description: "exploreCollection",
    icon: "M12 2a10 10 0 1 0 0 20 10 10 0 1 0 0-20Zm4.5 5.5-3 6-6 3 3-6 6-3Z"
  }
] as const;

export function HomeLinks({ discordEnabled }: { discordEnabled: boolean }) {
  const t = useTranslations("homeContent");
  return (
    <>
      <div className="yk-home-community-grid">
        <section aria-labelledby="home-community" className="yk-home-discord">
          <div>
            <h2 id="home-community">{t("joinTheYokkaiCommunity")}</h2>
            <p>{t("communityPacks")}</p>
          </div>
          <Link href="/?discord-reward=claim" className="yk-home-reward-action">
            {t("communityOptions")}
            <span aria-hidden="true">→</span>
          </Link>
          <div
            className="yk-home-reward-art yk-home-social-art"
            aria-hidden="true"
          >
            <span>
              <svg viewBox="0 0 24 24" fill="currentColor">
                {discordEnabled ? (
                  <path d={DISCORD_MARK_PATH} />
                ) : (
                  <path
                    d="M3 9h18v4H3zM5 13v8h14v-8M12 9v12m0-12C4 9 4 3 7 3c3 0 5 6 5 6Zm0 0c8 0 8-6 5-6-3 0-5 6-5 6Z"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                  />
                )}
              </svg>
            </span>
            <span>
              <svg viewBox="0 0 24 24" fill="currentColor">
                <path d="M18.9 2H22l-6.8 7.8L23.2 22h-6.3L12 15.6 6.4 22H3.1l7.3-8.4L.8 2h6.5l4.4 5.8L18.9 2Zm-1.1 18h1.8L6.3 3.9H4.4L17.8 20Z" />
              </svg>
            </span>
          </div>
        </section>
        <ReferralReminder packChoices homeCard />
      </div>
      <section
        aria-labelledby="home-learn"
        className="yk-home-panel yk-home-learn"
      >
        <h2 id="home-learn">{t("learnMore")}</h2>
        <div className="yk-home-guides">
          {guides.map(({ href, title, description, icon }) => (
            <Link key={href} href={href}>
              <svg
                viewBox="0 0 24 24"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d={icon} />
              </svg>
              <div>
                <h3>{t(title)}</h3>
                <p>{t(description)}</p>
              </div>
              <span aria-hidden="true">↗</span>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}

export function HomeSkeleton() {
  const t = useTranslations("homeContent");
  return (
    <div className="yk-home-skeleton" role="status">
      <span className="sr-only">{t("loadingPanel")}</span>
      <div />
      <div />
      <div />
    </div>
  );
}

export function HomePacks({ children }: { children: ReactNode }) {
  const t = useTranslations("homeContent");
  return (
    <section className="yk-home-panel" aria-labelledby="home-packs">
      <header className="yk-home-panel-heading">
        <h2 id="home-packs">{t("yourPacks")}</h2>
        <Link
          href="/boosters"
          className="yk-button yk-button-primary yk-home-panel-action"
        >
          {t("openABooster")}
          <span aria-hidden="true">↗</span>
        </Link>
      </header>
      <div className="yk-home-packs-grid">{children}</div>
    </section>
  );
}
