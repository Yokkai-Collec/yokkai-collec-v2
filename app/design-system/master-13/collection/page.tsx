import { readFile } from "node:fs/promises";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";
import { Topbar } from "@/components/topbar";
import type { CollectedCard } from "@/lib/data/cards";
import catalogue from "../../prestige/catalogue.json";
import { MixedCollection } from "./mixed-collection";
import { editions, personalEditions } from "./editions";
import { CertificatePreview } from "./certificate-preview";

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
      const edition = hidden.has(card.name)
        ? (owner === "akira" ? editions : personalEditions)[card.name]
        : undefined;
      const original = owner === "akira" && edition?.firstOwner === "Akira";
      return {
        ...card,
        rarity: card.rarity === "LR" ? "LR" : "SSR",
        instanceId: `demo-${hidden.has(card.name) ? "mystery" : "regular"}-${owner}-${i}`,
        catalogueImage: card.image,
        mysteryEdition: edition
          ? {
              closedAt: edition.date + "T12:00:00Z",
              participants: edition.participants
            }
          : undefined,
        obtainedAt: original ? edition.date + "T12:00:00Z" : obtainedAt,
        shiny: false,
        isEvolved: !!edition?.infinity,
        isFirstOwner: original,
        folderId: null,
        customImageUrl: null
      };
    });
}

export default async function LocalCollection({
  searchParams
}: {
  searchParams: Promise<{ certificate?: string; card?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const host = (await headers()).get("host") ?? "";
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host)) notFound();
  const { certificate, card } = await searchParams;
  if (
    certificate === "owner" ||
    certificate === "visitor" ||
    certificate === "showcase"
  ) {
    return (
      <>
        <Topbar preview view="collection" name="abdou" notifications={[]} />
        <main
          id="main-content"
          className="yk-game-main yk-card-browse-page mx-auto py-6"
        >
          <CertificatePreview
            key={certificate + card}
            role={certificate}
            ssr={card === "ssr"}
            english={(await getLocale()) === "en"}
          />
        </main>
      </>
    );
  }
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
