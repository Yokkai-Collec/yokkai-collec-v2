import { getLocale, getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { PublicInfoPage } from "@/components/public-info-page";
import { GuideHeading, GuideLink } from "@/components/collector-guide";
import { getDiscordInviteUrl } from "@/lib/discord-invite";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("legalUi");
  return {
    title: t("cardRarities"),
    description: t("learnHowYokkaiCardRaritiesAndPack")
  };
}

const tiers = [
  ["C", "Common", "69.4%", "0%"],
  ["R", "Rare", "20%", "0%"],
  ["SR", "Super Rare", "10%", "96.5%"],
  ["SSR", "Super Super Rare", "0.5%", "3%"],
  ["LR", "Legendary Rare", "0.1%", "0.5%"]
] as const;

export default async function RaritiesPage() {
  const t = await getTranslations("legalUi");
  const g = await getTranslations("guides");
  const prestige = await getTranslations("binderReleaseAnnouncement.prestige");
  const locale = await getLocale();
  const rate = (value: string) =>
    locale === "fr" ? value.replace(".", ",").replace("%", "\u00a0%") : value;
  return (
    <PublicInfoPage
      guide="rarities"
      eyebrow={t("collectorGuide")}
      title={t("cardRarities")}
      intro={t("everyCardBelongsToOneOfFive")}
      discordEnabled={Boolean(getDiscordInviteUrl())}
    >
      <div className="yk-guide-columns">
        <section className="yk-guide-panel">
          <GuideHeading icon="rarities">{g("oddsTitle")}</GuideHeading>
          <p>{g("packDifference")}</p>
          <table className="yk-guide-odds">
            <thead>
              <tr>
                <th scope="col">{g("tier")}</th>
                <th scope="col">Regular Pack</th>
                <th scope="col">Decision Pack</th>
              </tr>
            </thead>
            <tbody>
              {tiers.map(([code, name, regular, decision]) => (
                <tr key={code} data-rarity={code}>
                  <th scope="row">
                    <strong>{code}</strong>
                    <span>{name}</span>
                  </th>
                  <td>{rate(regular)}</td>
                  <td>{rate(decision)}</td>
                </tr>
              ))}
              <tr className="yk-rarity-row" data-rarity="LR-SHINY">
                <th scope="row">
                  <strong>LR SHINY</strong>
                </th>
                <td>{rate("0.0005%")}</td>
                <td>{rate("0.0025%")}</td>
              </tr>
            </tbody>
          </table>
          <p className="yk-guide-caption">{g("subset")}</p>
          <details>
            <summary>{g("oddsHelp")}</summary>
            <p>{t("theFirstFivePercentagesAreTheCurrent")}</p>
            <p>{t("decisionPacksOnlyContainHighRarityChoices")}</p>
          </details>
          <details>
            <summary>{t("liveOdds")}</summary>
            <p>{t("packOddsMayBeRebalancedAsThe")}</p>
            <GuideLink href="/boosters">{g("openPacks")}</GuideLink>
          </details>
        </section>
        <section className="yk-guide-panel">
          <GuideHeading icon="sparkle">
            {t("shinyAndEvolvedCards")}
          </GuideHeading>
          <p>{t("directlyPulledShinyCardsAreLRCards")}</p>
          <h3 className="yk-guide-divider">{g("fusion")}</h3>
          <ul className="yk-guide-recipes">
            {(
              [
                ["5", "SSR"],
                ["3", "LR"],
                ["3", "LR Shiny"]
              ] as const
            ).map(([count, type]) => (
              <li key={type}>
                <span>
                  {count} × {type}
                </span>
                <span aria-hidden="true">→</span>
                <strong>{type} ∞</strong>
              </li>
            ))}
          </ul>
          <p>{g("fusionNote")}</p>
          <GuideLink href="/collection">{g("collection")}</GuideLink>
        </section>
      </div>
      <section className="yk-guide-panel yk-guide-prestige">
        <GuideHeading icon="trophy">{prestige("title")}</GuideHeading>
        <p>{g("prestigeIntro")}</p>
        <ol>
          {(["first", "elite", "master"] as const).map(stage => (
            <li key={stage}>
              <h3>{prestige(`${stage}.title`)}</h3>
              <p>{prestige(`${stage}.goal`)}</p>
              <p>{prestige(`${stage}.reward`)}</p>
            </li>
          ))}
        </ol>
        <p className="yk-guide-caption">{g("prestigeNote")}</p>
      </section>
    </PublicInfoPage>
  );
}
