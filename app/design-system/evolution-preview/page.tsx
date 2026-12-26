import type { CollectedCard } from "@/lib/data/cards";
import { CollectionPreviewClient } from "@/components/collection-preview";
import { getTranslations } from "next-intl/server";
export const metadata = {
  title: "Evolution preview",
  robots: { index: false, follow: false }
};
const variants = [
  {
    id: "lr",
    name: "Broly",
    rarity: "LR" as const,
    shiny: false,
    isEvolved: false,
    count: 5
  },
  {
    id: "lr",
    name: "Broly",
    rarity: "LR" as const,
    shiny: true,
    isEvolved: false,
    count: 5
  },
  {
    id: "lr",
    name: "Broly",
    rarity: "LR" as const,
    shiny: false,
    isEvolved: true,
    count: 1
  },
  {
    id: "ssr",
    name: "Beerus",
    rarity: "SSR" as const,
    shiny: false,
    isEvolved: false,
    count: 5
  },
  {
    id: "ssr",
    name: "Beerus",
    rarity: "SSR" as const,
    shiny: true,
    isEvolved: true,
    count: 1
  }
];
const cards: CollectedCard[] = variants.flatMap((v, group) =>
  Array.from({ length: v.count }, (_, i) => ({
    id: v.id,
    name: v.name,
    rarity: v.rarity,
    shiny: v.shiny,
    isEvolved: v.isEvolved,
    instanceId: "evolution-" + group + "-" + i,
    category: "ANIME/MANGA",
    anime: "Dragon Ball",
    image: "/assets/booster-pack.png",
    catalogueImage: "/assets/booster-pack.png",
    obtainedAt: "2026-10-24T00:00:00Z",
    isFirstOwner: false,
    folderId: null,
    customImageUrl: null
  }))
);
export default async function EvolutionPreview({
  searchParams
}: {
  searchParams: Promise<{ special?: string }>;
}) {
  const { special } = await searchParams;
  if (
    process.env.NODE_ENV === "development" &&
    special &&
    ["lr", "ssr", "shiny"].includes(special)
  ) {
    const t = await getTranslations("collectionUi");
    const ssr = special === "ssr";
    const image = ssr
      ? "/assets/premium-examples/bbdou-card-1.png"
      : "/assets/landing/levi.webp";
    const copies: CollectedCard[] = Array.from(
      { length: ssr ? 7 : 5 },
      (_, i) => ({
        ...cards[0],
        id: ssr ? "madara" : "levi",
        instanceId: "fusion-preview-" + i,
        rarity: ssr ? "SSR" : "LR",
        shiny: special === "shiny",
        image,
        catalogueImage: image,
        name: ssr ? "Madara Uchiha" : "Levi Ackerman",
        anime: ssr ? "Naruto" : "Attack on Titan",
        obtainedAt: "2026-12-24T11:00:00Z",
        mysteryEdition:
          i === 0
            ? { closedAt: "2026-12-23T18:00:00Z", participants: 105 }
            : i === 1
              ? { closedAt: "2026-12-12T10:00:00Z", participants: 112 }
              : undefined
      })
    );
    return (
      <main className="mx-auto w-full max-w-6xl px-4 py-8">
        <CollectionPreviewClient
          cards={copies}
          initialSelectedId={copies[0].instanceId}
          pageHeading={<h1>{t("editionPreview")}</h1>}
        />
      </main>
    );
  }
  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-8">
      <CollectionPreviewClient
        cards={cards}
        pageHeading={<h1>Evolution preview</h1>}
      />
    </main>
  );
}
