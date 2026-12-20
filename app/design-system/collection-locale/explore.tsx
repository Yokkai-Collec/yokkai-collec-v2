"use client";

import { useCallback } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { SearchView, WishlistView } from "@/components/community-views";
import type { getCataloguePage, CollectedCard } from "@/lib/data/cards";
import { matchesCardSearch } from "@/lib/ui/card-search";

export function LocalExplore({
  cards,
  categories,
  view
}: {
  cards: CollectedCard[];
  categories: string[];
  view: "search" | "wishlist";
}) {
  const t = useTranslations("catalogueUi");
  const loadPage = useCallback<typeof getCataloguePage>(
    async ({
      query = "",
      rarity = [],
      category = [],
      page = 1,
      pageSize = 24
    } = {}) => {
      const matches = cards.filter(
        card =>
          matchesCardSearch(query, [card.name, card.anime, card.category]) &&
          (!category.length || category.includes(card.category)) &&
          (!rarity.length || rarity.includes(card.rarity))
      );
      return {
        cards: matches.slice((page - 1) * pageSize, page * pageSize),
        total: matches.length
      };
    },
    [cards]
  );
  return (
    <>
      <header className="yk-explore-heading">
        <div>
          <p className="eyebrow">
            {t(view === "search" ? "catalogOverline" : "wishlistOverline")}
          </p>
          <h1 className="yk-title mt-3">
            {t(view === "search" ? "catalogTitle" : "wishlistTitle")}
          </h1>
        </div>
        <nav className="yk-collection-tabs yk-explore-tabs">
          <Link
            href="?view=search"
            aria-current={view === "search" ? "page" : undefined}
          >
            {t("catalogTitle")}
          </Link>
          <Link
            href="?view=wishlist"
            aria-current={view === "wishlist" ? "page" : undefined}
          >
            {t("wishlistTitle")}
          </Link>
        </nav>
      </header>
      {view === "search" ? (
        <SearchView previewCategories={categories} loadPage={loadPage} />
      ) : (
        <div className="mt-8">
          <WishlistView
            previewCards={cards.map(card => ({
              ...card,
              createdAt: card.obtainedAt
            }))}
            onRemove={async () => {}}
          />
        </div>
      )}
    </>
  );
}
