"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { CardShell } from "@/components/card-shell";
import { FilterSection, RarityChips } from "@/components/collection-filters";
import { Button } from "@/components/ui";
import { YokaiCard } from "@/components/yokai-card";
import { getFolders, type Folder } from "@/lib/data/cards";
import {
  getCollectionCounts,
  getCollectionGroupsPage,
  type CollectionPage
} from "@/lib/data/collection-pages";
import { cardCosmeticPreviewLoadout } from "@/lib/ui/card-cosmetics";
import { toggleFilterValue } from "@/lib/ui/card-search";
import type { CollectionFilters } from "@/lib/ui/collection-filter";

type PageRequest = { after: string | null };
const PAGE_SIZE = 24;
const DEFAULT_FILTERS: CollectionFilters = {
  query: "",
  category: [],
  rarity: [],
  shinyOnly: false,
  folder: "",
  auctionOnly: false,
  lockedOnly: false,
  duplicatesOnly: false,
  sort: "rarity"
};

function FilterOption({
  label,
  selected,
  onClick
}: {
  label: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="yk-filter-option"
      aria-pressed={selected}
      onClick={onClick}
    >
      <span className="yk-filter-check" />
      <span>{label}</span>
    </button>
  );
}

export function CompatibleCardList({ cosmeticId }: { cosmeticId: string }) {
  const t = useTranslations("collectionUi");
  const filterPanelId = useId();
  const [expanded, setExpanded] = useState(false);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [categories, setCategories] = useState<string[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const hasFilters = Boolean(
    search ||
    filters.category.length ||
    filters.rarity.length ||
    filters.shinyOnly ||
    filters.duplicatesOnly ||
    filters.auctionOnly ||
    filters.lockedOnly ||
    filters.folder
  );

  useEffect(() => {
    let active = true;
    void getCollectionCounts().then(
      counts => {
        if (active && counts)
          setCategories(Object.keys(counts.categories).sort());
      },
      () => {}
    );
    void getFolders(true).then(
      folders => {
        if (active) setFolders(folders);
      },
      () => {}
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const query = search.trim();
      setFilters(current =>
        current.query === query ? current : { ...current, query }
      );
    }, 200);
    return () => window.clearTimeout(timer);
  }, [search]);

  return (
    <div className="yk-cosmetic-compatible-layout">
      <aside
        className="yk-cosmetic-compatible-filters"
        aria-label={t("collectionFilters")}
      >
        <Button
          variant="secondary"
          className="yk-cosmetic-filters-trigger"
          aria-expanded={expanded}
          aria-controls={filterPanelId}
          onClick={() => setExpanded(value => !value)}
        >
          {t("filters")}
        </Button>
        <div
          id={filterPanelId}
          className="yk-cosmetic-filters-content"
          data-expanded={expanded}
        >
          <button
            type="button"
            className="yk-filter-reset"
            disabled={!hasFilters}
            onClick={() => {
              setSearch("");
              setFilters(DEFAULT_FILTERS);
            }}
          >
            {t("resetFilters")}
          </button>
          <label className="yk-filter-search">
            <svg
              aria-hidden="true"
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-4-4" />
            </svg>
            <span className="sr-only">{t("searchCollection")}</span>
            <input
              type="search"
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder={t("search")}
            />
          </label>
          {(
            [
              ["shinyOnly", "shinyEvolved"],
              ["duplicatesOnly", "duplicatesOnly"]
            ] as const
          ).map(([field, label]) => (
            <button
              type="button"
              role="switch"
              className="yk-shiny-toggle"
              aria-checked={Boolean(filters[field])}
              key={field}
              onClick={() =>
                setFilters(current => ({
                  ...current,
                  [field]: !current[field]
                }))
              }
            >
              <span>{t(label)}</span>
              <i />
            </button>
          ))}
          <FilterSection
            title={t("rarity")}
            count={filters.rarity.length}
            sectionId="rarity"
          >
            <RarityChips
              selected={filters.rarity}
              onToggle={rarity =>
                setFilters(current => ({
                  ...current,
                  rarity: toggleFilterValue(current.rarity, rarity)
                }))
              }
            />
          </FilterSection>
          {categories.length > 0 && (
            <FilterSection
              title={t("category")}
              count={filters.category.length}
              sectionId="category"
            >
              {categories.map(category => (
                <FilterOption
                  key={category}
                  label={category}
                  selected={filters.category.includes(category)}
                  onClick={() =>
                    setFilters(current => ({
                      ...current,
                      category: toggleFilterValue(current.category, category)
                    }))
                  }
                />
              ))}
            </FilterSection>
          )}
          <FilterSection
            title={t("status")}
            count={Number(filters.auctionOnly) + Number(filters.lockedOnly)}
            sectionId="status"
          >
            {(
              [
                ["auctionOnly", "inAuctions"],
                ["lockedOnly", "lockedCards"]
              ] as const
            ).map(([field, label]) => (
              <FilterOption
                key={field}
                label={t(label)}
                selected={filters[field]}
                onClick={() =>
                  setFilters(current => ({
                    ...current,
                    [field]: !current[field]
                  }))
                }
              />
            ))}
          </FilterSection>
          <FilterSection
            title={t("folder")}
            count={filters.folder ? 1 : 0}
            sectionId="folder"
          >
            {[{ id: "unfiled", name: t("noFolder") }, ...folders].map(
              folder => (
                <FilterOption
                  key={folder.id}
                  label={folder.name}
                  selected={filters.folder === folder.id}
                  onClick={() =>
                    setFilters(current => ({
                      ...current,
                      folder: current.folder === folder.id ? "" : folder.id
                    }))
                  }
                />
              )
            )}
          </FilterSection>
        </div>
      </aside>
      <CompatibleCardResults
        key={JSON.stringify(filters)}
        cosmeticId={cosmeticId}
        filters={filters}
      />
    </div>
  );
}

function CompatibleCardResults({
  cosmeticId,
  filters
}: {
  cosmeticId: string;
  filters: CollectionFilters;
}) {
  const t = useTranslations("cosmeticShop");
  const collection = useTranslations("collectionUi");
  const [request, setRequest] = useState<PageRequest>({ after: null });
  const [result, setResult] = useState<{
    request: PageRequest;
    page: CollectionPage | null;
    failed: boolean;
  }>();
  const page = result?.page;
  const pending = result?.request !== request;
  const failed = !pending && result.failed;

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const next = await getCollectionGroupsPage(
          {
            ...filters,
            cosmetic: { id: cosmeticId, equippedOnly: false }
          },
          { after: request.after, limit: PAGE_SIZE }
        );
        if (!next) throw new Error("COLLECTION_PAGE_INVALID");
        if (!active) return;
        setResult(previous => {
          const groups = new Map(
            (previous?.page?.groups ?? []).map(group => [group.key, group])
          );
          for (const group of next.groups) groups.set(group.key, group);
          return {
            request,
            page: { ...next, groups: [...groups.values()] },
            failed: false
          };
        });
      } catch {
        if (active)
          setResult(previous => ({
            request,
            page: previous?.page ?? null,
            failed: true
          }));
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [cosmeticId, filters, request]);

  return (
    <div className="yk-cosmetic-compatible-list">
      {page && (
        <p role="status">
          {page.total > 0
            ? t("compatibleCardsProgress", {
                shown: page.groups.length,
                total: page.total
              })
            : t("noCompatibleCards")}
        </p>
      )}
      {page && page.groups.length > 0 && (
        <ul className="yk-card-grid yk-collection-grid yk-cosmetic-compatible-grid">
          {page.groups.map(({ key, copies }) => {
            const card = copies[0];
            if (!card) return null;
            return (
              <li key={key}>
                <CardShell interactive={false}>
                  <YokaiCard
                    {...card}
                    image={card.image}
                    fallbackImage={card.catalogueImage}
                    imageSizes="(max-width: 480px) 46vw, 190px"
                    cosmetics={cardCosmeticPreviewLoadout(cosmeticId)}
                    christmasMotion="grid"
                    hideFirstLrBadge
                  />
                </CardShell>
              </li>
            );
          })}
        </ul>
      )}
      {pending && <p role="status">{collection("loadingYourCards")}</p>}
      {failed && <p role="alert">{t("compatibleCardsUnavailable")}</p>}
      {(failed || page?.next) && (
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() =>
            setRequest({ after: failed ? request.after : (page?.next ?? null) })
          }
        >
          {t(failed ? "retryCompatibleCards" : "moreCompatibleCards")}
        </Button>
      )}
    </div>
  );
}
