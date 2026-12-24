import { readFile } from "node:fs/promises";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";
import { Topbar } from "@/components/topbar";
import type { CollectedCard } from "@/lib/data/cards";
import catalogue from "../../prestige/catalogue.json";
import { MixedCollection } from "./mixed-collection";
import { editions } from "./editions";

export const metadata = {
  title: "Collection · Mystery Auction",
  robots: { index: false, follow: false }
};

function previewCards(
  owner: string,
  mystery: string[],
  regular: string[] = []
) {
  const obtainedAt = new Date().toISOString();
  const hidden = new Set(mystery);
  return catalogue
    .filter(card => hidden.has(card.name) || regular.includes(card.name))
    .map((card, i): CollectedCard => {
      const edition = owner === "akira" ? editions[card.name] : undefined;
      const original = edition?.firstOwner === "Akira";
      return {
        ...card,
        rarity: card.rarity === "LR" ? "LR" : "SSR",
        instanceId: `demo-${hidden.has(card.name) ? "mystery" : "regular"}-${owner}-${i}`,
        catalogueImage: card.image,
        obtainedAt: original ? edition.date + "T12:00:00Z" : obtainedAt,
        shiny: false,
        isEvolved: !!edition?.infinity,
        isFirstOwner: original,
        folderId: null,
        customImageUrl: null
      };
    });
}

export default async function LocalCollection() {
  if (process.env.NODE_ENV !== "development") notFound();
  const host = (await headers()).get("host") ?? "";
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) notFound();
  const snapshot = await readFile(
    ".tools/mystery-collection.local.json",
    "utf8"
  ).catch(() => null);
  const owned: CollectedCard[] = snapshot
    ? JSON.parse(snapshot)
    : previewCards(
        "abdou",
        [],
        [
          "BTS",
          "HANNI",
          "JIMIN",
          "KAKASHI HATAKE",
          "SHANKS",
          "NAMI",
          "PAIN",
          "DRACULE MIHAWK"
        ]
      );
  const examples = previewCards("abdou", ["BLACKPINK", "FELIX", "ACE PORTGAS"]);
  const guestCards = previewCards("akira", Object.keys(editions), [
    "KAKASHI HATAKE",
    "MONKEY D. LUFFY",
    "SHANKS",
    "NAMI",
    "KONAN",
    "SABO",
    "PAIN",
    "DRACULE MIHAWK"
  ]);
  return (
    <>
      <Topbar preview view="collection" name="abdou" notifications={[]} />
      <main
        id="main-content"
        className="yk-game-main yk-card-browse-page mx-auto py-6"
      >
        <MixedCollection
          cards={[...owned, ...examples]}
          guestCards={guestCards}
          english={(await getLocale()) === "en"}
        />
      </main>
    </>
  );
}
