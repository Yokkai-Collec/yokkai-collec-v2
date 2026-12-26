import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import french from "@/messages/fr.json";
import english from "@/messages/en.json";
import fr from "@/messages/mystery-v2/fr.json";
import en from "@/messages/mystery-v2/en.json";
import { finaleScenes } from "./simulation";
import { MysteryPreview } from "./preview";
import { editions } from "@/lib/ui/mystery-v2-rules";

export const metadata = {
  title: "Mystery Auction V2 · Yokkai",
  robots: { index: false, follow: false }
};

export default async function Page({
  searchParams
}: {
  searchParams: Promise<{
    lang?: string;
    verified?: string;
    guide?: string;
    announcement?: string;
    edition?: string;
    finale?: string;
  }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { lang, verified, guide, edition, finale, announcement } =
    await searchParams;
  const initialScene = finaleScenes.find(scene => scene === finale);
  const initialEdition = editions.find(kind => kind === edition) ?? "legendary";
  const locale = lang === "en" ? "en" : "fr";
  const mysteryV2 = locale === "fr" ? fr : en;
  const {
    socialFriends,
    common,
    binderDiscovery,
    licenseFolders,
    collectionUi,
    catalogueUi,
    gameUi,
    profileFeatured,
    topbar,
    collectionShared,
    playerTitles,
    loyalty,
    mysteryAuction,
    profileUi,
    market,
    privateMessages,
    playerPreview,
    packs
  } = locale === "fr" ? french : english;
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{
        socialFriends,
        common,
        binderDiscovery,
        licenseFolders,
        collectionUi,
        catalogueUi,
        gameUi,
        profileFeatured,
        topbar,
        collectionShared,
        playerTitles,
        loyalty,
        mysteryAuction,
        profileUi: {
          ...profileUi,
          placeABidToJoinTheChat:
            verified === "0"
              ? mysteryV2.chatReadOnly
              : profileUi.placeABidToJoinTheChat
        },
        market,
        privateMessages,
        playerPreview,
        packs,
        mysteryV2
      }}
    >
      <MysteryPreview
        key={initialEdition + verified + initialScene}
        initialScene={initialScene}
        initialEdition={initialEdition}
        initialVerified={verified !== "0"}
        openAnnouncement={announcement === "1"}
        openGuide={guide === "1" && announcement !== "1"}
      />
    </NextIntlClientProvider>
  );
}
