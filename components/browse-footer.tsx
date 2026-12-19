"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import type { useCatalogueGrid } from "@/components/use-catalogue-grid";
import { Pagination } from "@/components/ui/pagination";
import { CARD_PAGE_SIZES, DEFAULT_CARD_PAGE_SIZE } from "@/lib/ui/pagination";

export function BrowseFooter({
  summary,
  children
}: {
  summary: string;
  children: ReactNode;
}) {
  const t = useTranslations("collectionUi");
  return (
    <div className="yk-browse-footer">
      <div className="yk-collection-pagination yk-collection-bottom">
        <div className="yk-collection-range">
          <button
            type="button"
            aria-label={t("backToTop")}
            title={t("backToTop")}
            onClick={event =>
              (event.currentTarget.closest("dialog") ?? window).scrollTo({
                top: 0,
                behavior: window.matchMedia("(prefers-reduced-motion: reduce)")
                  .matches
                  ? "instant"
                  : "smooth"
              })
            }
          >
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M12 20V4m-7 7 7-7 7 7" />
            </svg>
          </button>
          <span>{summary}</span>
        </div>
        {children}
      </div>
    </div>
  );
}

export function CardPagination({
  page,
  pageSize,
  total,
  onPageChange,
  scrollTargetId,
  albums = false,
  children
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  scrollTargetId: string;
  albums?: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("collectionUi");
  const format = useFormatter();
  if (!total) return null;
  const pageCount = Math.ceil(total / pageSize);
  const active = Math.min(page, pageCount);
  return (
    <BrowseFooter
      summary={t(albums ? "binderRange" : "cardRange", {
        first: format.number((active - 1) * pageSize + 1),
        last: format.number(Math.min(active * pageSize, total)),
        total
      })}
    >
      <Pagination
        page={active}
        pageCount={pageCount}
        onPageChange={onPageChange}
        scrollTargetId={scrollTargetId}
      />
      {children}
    </BrowseFooter>
  );
}

export function CataloguePageSize({
  grid,
  resetPage
}: {
  grid: ReturnType<typeof useCatalogueGrid>;
  resetPage: () => void;
}) {
  const tv = useTranslations("catalogueUi");
  const {
    gridRef,
    gridSize,
    pageSizes,
    pageSize,
    preferredSize,
    setPreferredSize
  } = grid;
  return (
    <label>
      {tv("cardsPerPage")}
      <select
        value={preferredSize}
        onChange={event => {
          const size = Number(event.target.value);
          setPreferredSize(size);
          if ((size ? pageSizes[size - 1] : gridSize.automatic) === pageSize)
            return;
          resetPage();
          gridRef.current?.scrollIntoView({ block: "start" });
        }}
      >
        <option value={0}>
          {tv("automaticPageSize", { count: gridSize.automatic })}
        </option>
        {pageSizes.map((size, index) => (
          <option key={size} value={index + 1}>
            {size}
          </option>
        ))}
      </select>
    </label>
  );
}

export function useWishlistPagination<T>(
  cards: T[],
  filterKey: string,
  scrollTargetId: string
) {
  const t = useTranslations("collectionUi");
  const [pageSize, setPageSize] = useState<number>(DEFAULT_CARD_PAGE_SIZE);
  const [position, setPosition] = useState({ filterKey, page: 1 });
  const page =
    position.filterKey === filterKey
      ? Math.min(position.page, Math.max(1, Math.ceil(cards.length / pageSize)))
      : 1;
  // Reset on filtering and clamp after removing the last card of a page.
  if (position.filterKey !== filterKey || position.page !== page)
    setPosition({ filterKey, page });
  return {
    visibleCards: cards.slice((page - 1) * pageSize, page * pageSize),
    footer: (
      <CardPagination
        page={page}
        total={cards.length}
        pageSize={pageSize}
        scrollTargetId={scrollTargetId}
        onPageChange={page => setPosition({ filterKey, page })}
      >
        <label>
          {t("cardsPerPage")}
          <select
            value={pageSize}
            onChange={event => {
              setPageSize(Number(event.target.value));
              setPosition({ filterKey, page: 1 });
              document
                .getElementById(scrollTargetId)
                ?.scrollIntoView({ block: "start" });
            }}
          >
            {CARD_PAGE_SIZES.map(size => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
      </CardPagination>
    )
  };
}
