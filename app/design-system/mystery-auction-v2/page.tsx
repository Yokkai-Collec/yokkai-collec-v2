import { notFound } from "next/navigation";
import { NextIntlClientProvider } from "next-intl";
import french from "@/messages/fr.json";
import english from "@/messages/en.json";
import fr from "@/messages/mystery-v2/fr.json";
import en from "@/messages/mystery-v2/en.json";
import { MysteryPreview } from "./preview";

export const metadata = {
  title: "Mystery Auction V2 · Yokkai",
  robots: { index: false, follow: false }
};

export default async function Page({
  searchParams
}: {
  searchParams: Promise<{ lang?: string; verified?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { lang, verified } = await searchParams;
  const locale = lang === "en" ? "en" : "fr";
  const mysteryV2 = locale === "fr" ? fr : en;
  const {
    socialFriends,
    common,
    topbar,
    collectionShared,
    playerTitles,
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
        topbar,
        collectionShared,
        playerTitles,
        mysteryAuction,
        profileUi: {
          ...profileUi,
          placeABidToJoinTheChat:
            verified === "0"
              ? mysteryV2.chatReadOnly
              : profileUi.placeABidToJoinTheChat,
          auctionChatPlaceholder: mysteryV2.chatPlaceholder
        },
        market,
        privateMessages,
        playerPreview,
        packs,
        mysteryV2
      }}
    >
      <MysteryPreview key={verified} initialVerified={verified !== "0"} />
    </NextIntlClientProvider>
  );
}
