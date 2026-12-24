"use client";

import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useMemo,
  type ReactNode
} from "react";
import type { CollectedCard } from "@/lib/data/cards";
import {
  collectionGroupKey,
  withEditionOrigins,
  selectGroupQuantity,
  type CollectionGroup
} from "@/lib/ui/collection-groups";
import {
  tradeOwnershipIndex,
  type OwnedTradeVariant
} from "@/lib/ui/trade-ownership";
import {
  useEditionCheck,
  EditionCheckStatus
} from "@/components/edition-check";
import { Button, Modal } from "@/components/ui";

const TradeSelection = createContext<{
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
} | null>(null);

const CollectionView = dynamic(
  () => import("@/components/collection").then(module => module.CollectionView),
  { loading: () => <CollectionBrowserLoading /> }
);

function CollectionBrowserLoading() {
  const t = useTranslations("packs");
  return (
    <p role="status" className="py-8 text-sm text-ink-2">
      {t("loadingCollection")}
    </p>
  );
}

export const TradeCollectionBrowser = memo(function TradeCollectionBrowser({
  cards,
  recipientName,
  recipientOwnedVariants,
  renderCardControls
}: {
  cards: CollectedCard[];
  recipientName?: string;
  recipientOwnedVariants?: ReadonlyMap<string, number>;
  renderCardControls: (group: CollectionGroup) => ReactNode;
}) {
  const categories = useMemo(
    () =>
      [...new Set(cards.map(card => card.category))].sort((a, b) =>
        a.localeCompare(b, "en-US")
      ),
    [cards]
  );
  return (
    <CollectionView
      cards={cards}
      categories={categories}
      readOnly
      recipientName={recipientName}
      recipientOwnedVariants={recipientOwnedVariants}
      renderCardControls={renderCardControls}
    />
  );
});

function TradeCardControls({
  group,
  ownedCount,
  ownershipName
}: {
  group: CollectionGroup;
  ownedCount: number;
  ownershipName?: string;
}) {
  const t = useTranslations();
  const { selected, onChange } = useContext(TradeSelection)!;
  const quantity = group.cards.filter(card =>
    selected.has(card.instanceId)
  ).length;
  return (
    <div
      className="yk-trade-picker-controls"
      data-selected={quantity > 0}
      data-group-key={group.key}
    >
      <div
        className="yk-trade-quantity"
        aria-label={t("socialUi.copiesOf", { name: group.representative.name })}
      >
        <button
          type="button"
          disabled={quantity === 0}
          aria-label={t("socialUi.removeCopy", {
            name: group.representative.name
          })}
          onClick={() =>
            onChange(selectGroupQuantity(selected, group.cards, quantity - 1))
          }
        >
          −
        </button>
        <output aria-live="polite">{quantity}</output>
        <button
          type="button"
          disabled={quantity === group.cards.length}
          aria-label={t("socialUi.addCopy", {
            name: group.representative.name
          })}
          onClick={() =>
            onChange(selectGroupQuantity(selected, group.cards, quantity + 1))
          }
        >
          +
        </button>
      </div>
      {(ownedCount > 0 || group.isFirstOwner) && (
        <div className="yk-trade-picker-badges">
          {ownedCount > 0 && (
            <span className="yk-trade-ownership is-owned">
              <svg aria-hidden="true" viewBox="0 0 16 16" fill="none">
                <path
                  d="m4 8 2.5 2.5L12 5"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              <span>
                {ownershipName
                  ? t("tradeDesign.alreadyOwnedBy", {
                      name: ownershipName,
                      count: ownedCount
                    })
                  : t("tradeDesign.alreadyOwned", { count: ownedCount })}
              </span>
            </span>
          )}
          {group.isFirstOwner && (
            <span className="yk-trade-first-owner">
              {t("tradeDesign.firstOwnerShort")}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
export function CardPicker({
  open,
  onClose,
  title,
  cards,
  ownedVariants,
  ownershipName,
  selected,
  onChange
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  cards: CollectedCard[];
  ownedVariants?: readonly OwnedTradeVariant[];
  ownershipName?: string;
  selected: Set<string>;
  onChange: (next: Set<string>) => void;
}) {
  const tPr4 = useTranslations();
  const check = useEditionCheck(open ? cards : []);
  const verified = useMemo(
    () => withEditionOrigins(cards, check.origins),
    [cards, check.origins]
  );
  const ownership = useMemo(
    () =>
      open && ownedVariants ? tradeOwnershipIndex(ownedVariants) : undefined,
    [open, ownedVariants]
  );
  const renderCardControls = useCallback(
    (group: CollectionGroup) => (
      <TradeCardControls
        group={group}
        ownedCount={
          ownership?.variants.get(collectionGroupKey(group.representative)) ?? 0
        }
        ownershipName={ownershipName}
      />
    ),
    [ownership, ownershipName]
  );
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      className="yk-trade-picker-modal yk-trade-collection-picker yk-friend-collection-modal yk-friend-card-grid-modal"
    >
      <EditionCheckStatus check={check} />
      {!check.blocked && (
        <TradeSelection.Provider value={{ selected, onChange }}>
          <TradeCollectionBrowser
            cards={verified}
            recipientName={ownershipName}
            recipientOwnedVariants={ownership?.variants}
            renderCardControls={renderCardControls}
          />
        </TradeSelection.Provider>
      )}
      <footer className="yk-trade-picker-footer">
        <span>{tPr4("socialUi.selectedCopies", { count: selected.size })}</span>
        <Button disabled={check.blocked} onClick={onClose}>
          {tPr4("socialUi.confirmSelection")}
        </Button>
      </footer>
    </Modal>
  );
}
