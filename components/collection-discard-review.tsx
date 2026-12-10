"use client";

import { useTranslations } from "next-intl";
import type { CollectedCard } from "@/lib/data/cards";
import { YokaiCard } from "@/components/yokai-card";

export function CollectionDiscardReview({
  cards,
  disabled,
  onRemove
}: {
  cards: CollectedCard[];
  disabled: boolean;
  onRemove: (instanceId: string) => void;
}) {
  const t = useTranslations("collectionUi");
  return (
    <section className="yk-discard-review" aria-label={t("discardReviewCards")}>
      <p className="yk-discard-review-help">{t("discardReviewHelp")}</p>
      {cards.length ? (
        <ul className="yk-discard-review-grid">
          {cards.map(card => (
            <li key={card.instanceId} data-copy-id={card.instanceId}>
              <YokaiCard
                {...card}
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
    </section>
  );
}
