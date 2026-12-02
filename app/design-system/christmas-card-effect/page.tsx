import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { YokaiCard } from "@/components/yokai-card";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("cosmeticShop.christmasPreview");
  return { title: t("title"), robots: { index: false, follow: false } };
}

const cards = [
  {
    name: "Tony Tony Chopper",
    rarity: "SSR" as const,
    category: "ANIME/MANGA",
    anime: "One Piece",
    image: "/assets/events/christmas/cards/tony-tony-chopper.webp"
  },
  {
    name: "Karina",
    rarity: "LR" as const,
    category: "ARTIST",
    anime: "aespa",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/e2fd4905538b7187f688d1c6189c38f1f5d96dad94ffdf71505d5604089792ff-410cc4d038413580"
  },
  {
    name: "Asta",
    rarity: "LR" as const,
    category: "ANIME/MANGA",
    anime: "Black Clover",
    image: "/assets/events/christmas/cards/asta.webp"
  },
  {
    name: "Jon Snow",
    rarity: "LR" as const,
    category: "SERIE",
    anime: "Game Of Thrones",
    image: "/assets/events/christmas/cards/jon-snow.webp"
  }
];

export default async function ChristmasCardEffectPreview() {
  if (process.env.NODE_ENV !== "development") notFound();
  const t = await getTranslations("cosmeticShop.christmasPreview");
  const featured = cards[3];

  return (
    <main className="mx-auto w-full max-w-[1120px] space-y-8 p-4 sm:p-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-4xl">{t("title")}</h1>
          <p className="mt-2 text-sm text-ink-2">{t("description")}</p>
        </div>
        <Link
          href="/shop?cosmetic=christmas_frame_lr"
          className="yk-button yk-button-primary"
        >
          {t("openShop")}
        </Link>
      </header>

      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {cards.map(card => (
          <div className="grid grid-cols-2 gap-2" key={card.name}>
            {[false, true].map(withEffect => (
              <figure key={String(withEffect)} className="min-w-0">
                <YokaiCard
                  {...card}
                  animated={false}
                  christmasEffectDisabled={!withEffect}
                  cosmetics={
                    withEffect
                      ? {
                          animation: `christmas_frame_${card.rarity.toLowerCase()}`
                        }
                      : undefined
                  }
                />
                <figcaption className="mt-2 text-center text-xs text-ink-2">
                  {t(withEffect ? "after" : "before")}
                </figcaption>
              </figure>
            ))}
          </div>
        ))}
      </div>
      <div className="mx-auto w-full max-w-[260px]">
        <YokaiCard
          {...featured}
          animated={false}
          christmasMotion="full"
          cosmetics={{ animation: "christmas_frame_lr" }}
        />
      </div>
    </main>
  );
}
