import { getTranslations } from "next-intl/server";
import { CollectionPreviewClient } from "@/components/collection-preview";
import { LocalExplore } from "./explore";
import {
  MarketPreview,
  MarketPreviewMessenger
} from "@/components/market-preview";
import { SiteFooter } from "@/components/site-footer";
import { Topbar } from "@/components/topbar";
import profile from "@/lib/premium/profile-example.json";
import winter from "@/data/christmas-cards.json";
import blackout from "@/data/blackout-cards.json";
import type { CollectedCard, Rarity } from "@/lib/data/cards";

export const metadata = {
  title: "Collection · Aperçu local",
  robots: { index: false }
};
const categories = [
  "ANIME/MANGA",
  "ARTIST",
  "BRAINROT",
  "CHARACTERS",
  "COMICS",
  "DISNEY",
  "DISNEY CHANNEL",
  "ESPORT",
  "FILM",
  "INTERNET PERSONALITY",
  "KDRAMA",
  "KPOP",
  "MANHWA",
  "MEME",
  "NBA",
  "SAGA",
  "SERIE",
  "SPORT",
  "VIDEO GAMES",
  "VOCALOID",
  "WWE"
];
const designs = [
  ...profile.cards.map(card => ({ ...card, image: card.still })),
  ...["Monkey D. Luffy", "Levi Ackerman", "Satoru Gojo", "Lucia", "Jason"].map(
    (name, i) => ({
      name,
      anime: [
        "One Piece",
        "Attack on Titan",
        "Jujutsu Kaisen",
        "GTA VI",
        "GTA VI"
      ][i],
      category: i < 3 ? "ANIME/MANGA" : "VIDEO GAMES",
      image:
        "/assets/" +
        [
          "landing/luffy.webp",
          "landing/levi.webp",
          "premium-examples/gojo-original.png",
          "events/gta-sunset/lucia.png",
          "events/gta-sunset/jason.png"
        ][i]
    })
  ),
  {
    name: "Satoru Gojo",
    anime: "Jujutsu Kaisen",
    category: "ANIME/MANGA",
    image: "/assets/premium-examples/gojo-custom-still.webp"
  },
  ...blackout.map(c => ({
    ...c,
    category: c.id.includes("jinwoo") ? "MANHWA" : "ANIME/MANGA",
    image: c.artwork
  })),
  ...winter
];
const tiers: Rarity[] = ["LR", "SSR", "SR", "R", "C"];
const cards = Array.from(
  { length: designs.length * 3 },
  (_, i): CollectedCard => {
    const c = designs[i % designs.length];
    return {
      id: "local-" + i,
      instanceId: "copy-" + i,
      name: c.name,
      anime: c.anime,
      category: c.category,
      rarity: tiers[Math.floor((i * 5) / (designs.length * 3))],
      image: c.image,
      catalogueImage: c.image,
      obtainedAt: new Date(Date.UTC(2026, 11, 15 - i)).toISOString(),
      shiny: i % 11 === 4,
      isEvolved: i % 29 === 7,
      locked: i % 4 === 0,
      isFirstOwner: i % 5 === 0,
      folderId: i % 7 === 1 ? "favorites" : null,
      customImageUrl: null
    };
  }
).flatMap((card, i) =>
  i % 6 === 1 ? [card, { ...card, instanceId: "double-" + i }] : [card]
);
export default async function LocalCollection({
  searchParams
}: {
  searchParams: Promise<{ view?: string; locked?: string }>;
}) {
  const { view: target, locked } = await searchParams;
  const view =
    target === "search" || target === "wishlist" || target === "market"
      ? target
      : "collection";
  const t = await getTranslations("gameUi");
  return (
    <div className="w-full">
      <Topbar view={view} name="Kitsune" karas={10887} notifications={[]} />
      <main
        id="main-content"
        className={
          view === "collection"
            ? "yk-game-main yk-card-browse-page mx-auto py-6"
            : "mx-auto w-full yk-card-browse-page px-6 py-10"
        }
      >
        {view === "market" ? (
          <MarketPreview
            progressive
            pageHeading={<h1 className="yk-title">Marché</h1>}
          />
        ) : view !== "collection" ? (
          <LocalExplore
            view={view}
            cards={cards.filter(c => !c.instanceId.startsWith("double-"))}
            categories={categories}
          />
        ) : (
          <CollectionPreviewClient
            key={locked === "all" ? "all" : "normal"}
            simulateLockedCollection={locked === "all"}
            cards={cards}
            categories={categories}
            pageHeading={
              <div>
                <p className="eyebrow">{t("everyCardYouOwn")}</p>
                <h1 className="yk-title mt-3">{t("collection")}</h1>
              </div>
            }
          />
        )}
      </main>
      <SiteFooter
        note={
          view === "collection"
            ? t("yourCollectionIsSavedToYourAccount")
            : undefined
        }
      />
      <MarketPreviewMessenger />
    </div>
  );
}
