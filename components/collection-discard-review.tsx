"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Pagination } from "@/components/ui";
import type { CardCosmeticLoadout } from "@/lib/ui/card-cosmetics";
import type { CollectedCard } from "@/lib/data/cards";
import { YokaiCard } from "@/components/yokai-card";

export function CollectionDiscardReview({
  cards,
  disabled,
  cosmetics,
  christmasDisabled,
  onRemove
}: {
  cards: CollectedCard[];
  disabled: boolean;
  cosmetics?: Record<string, CardCosmeticLoadout>;
  christmasDisabled?: string[];
  onRemove: (instanceId: string) => void;
}) {
  const t = useTranslations("collectionUi");
  const [page, setPage] = useState(1);
  const pageCount = Math.max(1, Math.ceil(cards.length / 60));
  const activePage = Math.min(page, pageCount);
  const visible = cards.slice((activePage - 1) * 60, activePage * 60);
  return (
    <section className="yk-discard-review" aria-label={t("discardReviewCards")}>
      <p className="yk-discard-review-help">{t("discardReviewHelp")}</p>
      {cards.length ? (
        <ul className="yk-discard-review-grid">
          {visible.map(card => (
            <li key={card.instanceId} data-copy-id={card.instanceId}>
              <YokaiCard
                {...card}
                cosmetics={cosmetics?.[card.instanceId] ?? card.cosmetics}
                christmasEffectDisabled={
                  christmasDisabled?.includes(card.instanceId) ??
                  card.christmasEffectDisabled
                }
                image={card.customImageUrl ?? card.image}
                fallbackImage={card.catalogueImage}
                animated={false}
                imageSizes="(max-width: 480px) 40vw, 150px"
              />
              <button
                type="button"
                className="yk-discard-review-remove"
                disabled={disabled}
                aria-label={t("removeFromDiscard", { name: card.name })}
                title={t("removeFromDiscard", { name: card.name })}
                onClick={event => {
                  if (disabled) return;
                  const item = event.currentTarget.closest("li");
                  const neighbour =
                    item?.nextElementSibling ?? item?.previousElementSibling;
                  const focusTarget =
                    neighbour?.querySelector<HTMLButtonElement>("button") ??
                    event.currentTarget
                      .closest("dialog")
                      ?.querySelector<HTMLButtonElement>(
                        "[data-discard-cancel]"
                      );
                  focusTarget?.focus({ preventScroll: true });
                  onRemove(card.instanceId);
                }}
              >
                <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
                  <path
                    d="m6 6 8 8M14 6l-8 8"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p role="status" className="yk-discard-review-empty">
          {t("discardReviewEmpty")}
        </p>
      )}
      {pageCount > 1 && (
        <div className="yk-discard-review-pagination">
          <Pagination
            page={activePage}
            pageCount={pageCount}
            onPageChange={setPage}
          />
        </div>
      )}
    </section>
  );
}
