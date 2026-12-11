import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  FilterGroup,
  FilterSection,
  RarityChips
} from "@/components/collection-filters";
import type { Rarity } from "@/lib/data/cards";
import type { MarketQuery } from "@/lib/data/market";

export function MarketFilterPanel({
  id,
  open,
  onClose,
  query,
  setQuery,
  resetDisabled,
  onReset,
  rarity,
  toggleRarity,
  rarityOptions,
  categories,
  category,
  setCategory,
  children,
  extras,
  personal,
  sort,
  sortOptions,
  setSort
}: {
  id: string;
  open: boolean;
  onClose: () => void;
  query: string;
  setQuery: (value: string) => void;
  resetDisabled: boolean;
  onReset: () => void;
  rarity: readonly Rarity[];
  toggleRarity: (value: Rarity) => void;
  rarityOptions?: readonly Rarity[];
  categories: readonly string[];
  category: string;
  setCategory: (value: string) => void;
  children?: ReactNode;
  extras?: ReactNode;
  personal?: ReactNode;
  sort?: MarketQuery["sort"];
  sortOptions?: readonly MarketQuery["sort"][];
  setSort: (value: MarketQuery["sort"]) => void;
}) {
  const t = useTranslations("market");
  const queryId = id.replace("-filters", "-query");
  return (
    <>
      {open && (
        <button
          type="button"
          className="yk-filter-backdrop"
          aria-label={t("closeFilters")}
          onClick={onClose}
        />
      )}
      <aside
        id={id}
        className={`yk-collection-sidebar yk-market-sidebar ${open ? "yk-sidebar-open" : ""}`}
        aria-label={t("filterLabel")}
        onKeyDown={event => event.key === "Escape" && onClose()}
      >
        <div className="yk-sidebar-mobile-head">
          <strong>{t("filters")}</strong>
          <button
            type="button"
            aria-label={t("closeFilters")}
            onClick={onClose}
          >
            ×
          </button>
        </div>
        <button
          type="button"
          className="yk-filter-reset"
          disabled={resetDisabled}
          onClick={onReset}
        >
          <svg
            aria-hidden="true"
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
            <path d="M3 3v5h5" />
          </svg>
          {t("reset")}
        </button>
        <div className="yk-filter-search">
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
          <input
            id={queryId}
            type="search"
            value={query}
            aria-label={t("search")}
            onChange={event => setQuery(event.target.value)}
            placeholder={t("searchPlaceholder")}
          />
        </div>
        {extras}
        <div className="yk-market-filter-scroll">
          {(personal || sortOptions) && (
            <FilterGroup title={t("sort")}>
              {personal}
              {sortOptions?.map(value => (
                <button
                  type="button"
                  key={value}
                  className="yk-filter-option"
                  aria-pressed={sort === value}
                  onClick={() => setSort(value)}
                >
                  <span className="yk-filter-check" />
                  <span>
                    {t("label" + value[0].toUpperCase() + value.slice(1))}
                  </span>
                </button>
              ))}
            </FilterGroup>
          )}
          {children}
          <FilterSection title="Rarity" count={rarity.length}>
            <RarityChips
              selected={rarity}
              options={rarityOptions}
              onToggle={toggleRarity}
            />
          </FilterSection>
          <FilterSection title="Category" count={category ? 1 : 0}>
            {categories.map(value => (
              <button
                type="button"
                key={value}
                className="yk-filter-option"
                aria-pressed={category === value}
                onClick={() => setCategory(category === value ? "" : value)}
              >
                <span className="yk-filter-check" />
                <span>{value}</span>
              </button>
            ))}
          </FilterSection>
        </div>
      </aside>
    </>
  );
}
