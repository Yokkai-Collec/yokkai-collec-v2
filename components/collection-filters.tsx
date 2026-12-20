import { useTranslations } from "next-intl";
import type { Rarity } from "@/lib/data/cards";
import { useFilterSectionsOpen } from "@/hooks/use-filter-sections-open";

const rarityText: Record<Rarity, string> = {
  C: "text-rarity-c",
  R: "text-rarity-r",
  SR: "text-rarity-sr",
  SSR: "text-rarity-ssr",
  LR: "text-rarity-lr"
};
const chipOrder: Rarity[] = ["LR", "SSR", "SR", "R", "C"];

// Open/closed state is remembered per section (shared by every filter panel); Reset filters only clears the count.
export function FilterSection({
  sectionId,
  title,
  count = 0,
  defaultOpen = false,
  children
}: {
  sectionId?: string;
  title: string;
  count?: number;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const tu = useTranslations("collectionShared");
  sectionId ??= title.toLowerCase();
  const [sectionsOpen, setSectionOpen] = useFilterSectionsOpen();
  const open = sectionsOpen[sectionId] ?? defaultOpen;
  return (
    <details
      className="yk-filter-section"
      open={open}
      onToggle={event => setSectionOpen(sectionId, event.currentTarget.open)}
    >
      <summary
        aria-expanded={open}
        aria-label={
          count > 0
            ? tu("activeFilters", {
                title: tu("filterSectionTitle", { title }),
                count
              })
            : undefined
        }
      >
        <span>
          {tu("filterSectionTitle", { title })}
          {count > 0 && <span className="yk-filter-count"> · {count}</span>}
        </span>
        <svg
          aria-hidden="true"
          width="14"
          height="14"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path d="m7 10 5 5 5-5" />
        </svg>
      </summary>
      <div className="yk-filter-section-content">{children}</div>
    </details>
  );
}

// Always-visible group (no fold), e.g. Sort by right under the search field.
export function FilterGroup({
  title,
  children
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="yk-filter-section" role="group" aria-label={title}>
      <p className="yk-filter-heading" aria-hidden="true">
        {title}
      </p>
      <div className="yk-filter-section-content">{children}</div>
    </div>
  );
}

export function RarityChips({
  selected,
  count,
  onToggle,
  options = chipOrder
}: {
  selected: readonly Rarity[];
  count?: (rarity: Rarity) => number;
  onToggle: (rarity: Rarity) => void;
  options?: readonly Rarity[];
}) {
  return (
    <div className="yk-rarity-chips">
      {options.map(r => (
        <button
          type="button"
          key={r}
          className={`yk-rarity-chip ${rarityText[r]}`}
          aria-pressed={selected.includes(r)}
          onClick={() => onToggle(r)}
        >
          <span>{r}</span>
          {count && <strong>{count(r)}</strong>}
        </button>
      ))}
    </div>
  );
}

export function FilterResetIcon() {
  return (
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
  );
}

export function FilterSearchIcon() {
  return (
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
  );
}
