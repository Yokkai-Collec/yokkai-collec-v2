import { notFound } from "next/navigation";
import { BinderReleaseAnnouncementPreview } from "@/components/binder-release-announcement";
import { NextIntlClientProvider } from "next-intl";
import fr from "@/messages/fr.json";
import en from "@/messages/en.json";

export const metadata = { robots: { index: false, follow: false } };

export default async function Page({
  searchParams
}: {
  searchParams: Promise<{ locale?: string; release?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { locale: requested, release } = await searchParams;
  const locale = requested === "en" ? "en" : "fr";
  const messages = locale === "fr" ? fr : en;
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{
        common: messages.common,
        collectionUi: messages.collectionUi,
        collectionShared: messages.collectionShared,
        playerTitles: messages.playerTitles,
        binderReleaseAnnouncement: messages.binderReleaseAnnouncement
      }}
    >
      <main className="yk-game-main">
        <BinderReleaseAnnouncementPreview
          management={release === "management"}
        />
      </main>
    </NextIntlClientProvider>
  );
}
