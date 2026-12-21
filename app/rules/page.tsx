import { getTranslations } from "next-intl/server";
import type { Metadata } from "next";
import { PublicInfoPage } from "@/components/public-info-page";
import { GuideHeading, GuideLink } from "@/components/collector-guide";
import { getDiscordInviteUrl } from "@/lib/discord-invite";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("legalUi");
  return {
    title: t("communityRules"),
    description: t("theFairPlayAndCommunityRulesFor")
  };
}
export default async function RulesPage() {
  const t = await getTranslations("legalUi");
  const g = await getTranslations("guides");
  const footer = await getTranslations("siteFooter");
  return (
    <PublicInfoPage
      guide="rules"
      eyebrow={t("playFair")}
      title={t("communityRules")}
      intro={t("yokkaiIsBuiltAroundCollectingTradingAnd")}
      discordEnabled={Boolean(getDiscordInviteUrl())}
    >
      <div className="yk-guide-columns">
        <div className="yk-guide-panel yk-guide-rules">
          <section>
            <GuideHeading icon="social">
              {t("respectOtherCollectors")}
            </GuideHeading>
            <ul>
              <li>{t("noHarassmentHateSpeechThreatsOrTargeted")}</li>
              <li>{t("noSpamImpersonationScamsOrMisleadingTrade")}</li>
              <li>{t("keepProfilesMessagesAndSharedContentAppropriate")}</li>
            </ul>
          </section>
          <section>
            <GuideHeading icon="rules">{t("keepTheGameFair")}</GuideHeading>
            <ul>
              <li>{t("doNotAutomatePackOpeningsOrOther")}</li>
              <li>{t("doNotExploitBugsManipulateRequestsOr")}</li>
              <li>{t("doNotCreateAccountsToFarmReferrals")}</li>
            </ul>
          </section>
          <section>
            <GuideHeading icon="trade">{g("tradeTitle")}</GuideHeading>
            <ul>
              <li>
                {t("reviewEveryCardAndKaraAmountBefore", { unit: "Kara" })}
              </li>
              <li>{g("honestMarket")}</li>
              <li>{g("realMoney")}</li>
            </ul>
          </section>
        </div>
        <div className="yk-guide-stack">
          <section className="yk-guide-panel">
            <GuideHeading icon="flag">{t("reportsAndModeration")}</GuideHeading>
            <ol>
              <li>{g("reportWhere")}</li>
              <li>{g("reportHow")}</li>
              <li>{g("reportBlock")}</li>
            </ol>
            <p className="yk-guide-divider">
              {t("useTheInAppReportToolsWhen")}
            </p>
          </section>
          <section className="yk-guide-panel">
            <GuideHeading icon="binder">{g("references")}</GuideHeading>
            <GuideLink href="/terms">{footer("termsOfUse")}</GuideLink>
            <GuideLink href="/privacy">{footer("privacyPolicy")}</GuideLink>
          </section>
        </div>
      </div>
    </PublicInfoPage>
  );
}
