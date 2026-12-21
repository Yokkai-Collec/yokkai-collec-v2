import { getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { PublicInfoPage } from "@/components/public-info-page";
import { GuideHeading, GuideLink } from "@/components/collector-guide";
import { getDiscordInviteUrl } from "@/lib/discord-invite";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("legalUi");
  return {
    title: t("about"),
    description: t("learnAboutYokkaiCollecAndHowThe")
  };
}

export default async function InfoPage() {
  const t = await getTranslations("legalUi");
  const g = await getTranslations("guides");
  const discordEnabled = Boolean(getDiscordInviteUrl());
  const features = [
    ["info", "/boosters", g("packsTitle"), g("packsBody"), g("openPacks")],
    [
      "binder",
      "/collection",
      g("bindersTitle"),
      g("bindersBody"),
      g("collection")
    ],
    ["trade", "/market", g("marketTitle"), g("marketBody"), g("market")],
    ["profile", "/profile", g("profileTitle"), g("profileBody"), g("profile")],
    [
      "social",
      "/social/everyone",
      g("socialTitle"),
      g("socialBody"),
      g("feed")
    ],
    ["trophy", "/leaderboard", g("rankTitle"), g("rankBody"), g("rankLink")]
  ] as const;
  return (
    <PublicInfoPage
      guide="info"
      eyebrow={t("aboutTheProject")}
      title={t("whatIsYokkai")}
      intro={t("yokkaiCollecIsAFanMadeOnline")}
      discordEnabled={discordEnabled}
    >
      <div className="yk-guide-features">
        {features.map(([icon, href, title, body, link]) => (
          <section className="yk-guide-panel" key={href}>
            <GuideHeading icon={icon}>{title}</GuideHeading>
            <p>{body}</p>
            <GuideLink href={href}>{link}</GuideLink>
          </section>
        ))}
      </div>
      <section className="yk-guide-strip">
        <div>
          <GuideHeading icon="event">{g("eventsTitle")}</GuideHeading>
          <p>{g("eventsBody")}</p>
        </div>
        <GuideLink href="/events">{g("eventsLink")}</GuideLink>
      </section>
      <section className="yk-guide-note">
        <h2>{t("anUnofficialFanProject")}</h2>
        <p>{t("yokkaiCollecIsNotAffiliatedWithOr")}</p>
        {discordEnabled && (
          <GuideLink href="/discord">{g("discord")}</GuideLink>
        )}
      </section>
    </PublicInfoPage>
  );
}
