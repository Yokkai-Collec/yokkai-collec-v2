import { notFound } from "next/navigation";
import { MarketReleaseAnnouncementPreview } from "@/components/market-release-announcement";
import { NextIntlClientProvider } from "next-intl";
import fr from "@/messages/fr.json";
import en from "@/messages/en.json";

export const metadata = { robots: { index: false, follow: false } };

export default async function Page({
  searchParams
}: {
  searchParams: Promise<{ locale?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { locale: requested } = await searchParams;
  const locale = requested === "en" ? "en" : "fr";
  const messages = locale === "fr" ? fr : en;
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{
        common: messages.common,
        marketReleaseAnnouncement: messages.marketReleaseAnnouncement
      }}
    >
      <main className="yk-game-main">
        <MarketReleaseAnnouncementPreview />
      </main>
    </NextIntlClientProvider>
  );
}
