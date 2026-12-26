"use client";
import type { ComponentProps, ReactNode } from "react";
import { useEffect, useState } from "react";
import { CollectionView } from "@/components/collection";
import type { CollectedCard, Folder } from "@/lib/data/cards";
import { evolutionEditions } from "@/lib/ui/evolution-images";

// Local-only simulation of the Collection actions (no RPC). Every call is logged on
// window.__collectionPreviewActions so browser checks can assert what a click triggered.
declare global {
  interface Window {
    __collectionPreviewActions?: string[];
  }
}
const record = (entry: string) => {
  (window.__collectionPreviewActions ??= []).push(entry);
};

export function CollectionPreviewClient({
  cards: initialCards,
  initialSelectedId,
  detailPreview,
  simulateLockedCollection = false,
  categories = ["Anime", "Manga"],
  pageHeading
}: {
  cards: CollectedCard[];
  initialSelectedId?: string;
  detailPreview?: Pick<
    ComponentProps<typeof CollectionView>,
    "renderPreviewCard" | "renderPreviewCertificate" | "onPreviewAction"
  >;
  simulateLockedCollection?: boolean;
  categories?: string[];
  pageHeading?: ReactNode;
}) {
  const [cards, setCards] = useState(() =>
    simulateLockedCollection
      ? Array.from({ length: 25_001 }, (_, i) => ({
          ...initialCards[i % initialCards.length],
          instanceId: "locked-preview-" + i,
          locked: true
        }))
      : initialCards
  );
  const [folders, setFolders] = useState<Folder[]>([
    { id: "favorites", name: "Favoris" }
  ]);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.has("filters")) {
      const frame = window.requestAnimationFrame(() =>
        document
          .querySelector<HTMLButtonElement>(".yk-mobile-filter-trigger")
          ?.click()
      );
      return () => window.cancelAnimationFrame(frame);
    }
    if (params.has("detail")) {
      const frame = window.requestAnimationFrame(() =>
        document
          .querySelector<HTMLButtonElement>(".yk-collection-card")
          ?.click()
      );
      return () => window.cancelAnimationFrame(frame);
    }
    const selection = params.get("select");
    if (!selection) return;
    const frame = window.requestAnimationFrame(() => {
      document
        .querySelector<HTMLButtonElement>(".yk-collection-summary .yk-button")
        ?.click();
      window.requestAnimationFrame(() => {
        const cardButtons = [
          ...document.querySelectorAll<HTMLButtonElement>(".yk-collection-card")
        ];
        const count =
          selection === "all"
            ? cardButtons.length
            : selection === "many"
              ? 5
              : 1;
        cardButtons.slice(0, count).forEach(button => button.click());
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);
  const update = (instanceId: string, patch: Partial<CollectedCard>) =>
    setCards(current =>
      current.map(card =>
        card.instanceId === instanceId ? { ...card, ...patch } : card
      )
    );
  return (
    <CollectionView
      initialSelectedId={initialSelectedId}
      previewOnly={!!initialSelectedId || !!detailPreview}
      {...detailPreview}
      pageHeading={pageHeading}
      cards={cards}
      presentation={{
        "preview-evolve-2": {
          frozen: { remaining: "12 min" },
          destructionValue: 4
        },
        "preview-evolve-0": { destructionValue: 4 },
        "preview-evolve-1": { destructionValue: 4 },
        "preview-evolve-3": { destructionValue: 4 },
        "preview-evolve-4": { destructionValue: 4 }
      }}
      categories={categories}
      folders={folders}
      onCreateFolder={async name => {
        record(`folder:${name}`);
        setFolders(current => [
          ...current,
          { id: `folder-${current.length}`, name }
        ]);
      }}
      onLockCards={async ids => {
        const selected = new Set(ids);
        record("lock-selection:" + selected.size);
        setCards(current =>
          current.map(card =>
            selected.has(card.instanceId) ? { ...card, locked: true } : card
          )
        );
      }}
      onUnlockCards={async ids => {
        const count = ids.length;
        if (!count) throw new Error("INVALID_CARD_SELECTION");
        const selected = new Set(ids);
        const next = cards.filter(
          card =>
            card.locked &&
            card.instanceId !== "preview-evolve-2" &&
            selected.has(card.instanceId)
        );
        if (next.length !== count) throw new Error("LOCK_SELECTION_CHANGED");
        const unlock = new Set(next.map(card => card.instanceId));
        record("unlock:" + count);
        setCards(current =>
          current.map(card =>
            unlock.has(card.instanceId) ? { ...card, locked: false } : card
          )
        );
      }}
      onSetLocked={async (instanceId, locked) => {
        record(`lock:${instanceId}:${locked}`);
        update(instanceId, { locked });
      }}
      onMoveCard={async (instanceId, folderId) => {
        record(`move:${instanceId}:${folderId}`);
        update(instanceId, { folderId });
      }}
      onMoveCards={async (instanceIds, folderId) => {
        record(`moveMany:${instanceIds.length}:${folderId}`);
        setCards(current =>
          current.map(card =>
            instanceIds.includes(card.instanceId) ? { ...card, folderId } : card
          )
        );
      }}
      onCreateAuction={async (instanceId, price, duration) => {
        record(`auction:${instanceId}:${price}:${duration}`);
      }}
      onEvolve={async instanceIds => {
        record(`evolve:${instanceIds.join(",")}`);
        const source = cards.find(card => card.instanceId === instanceIds[0])!;
        const consumed = new Set(instanceIds);
        const evolved = {
          ...source,
          mysteryEdition: evolutionEditions(
            cards.filter(card => consumed.has(card.instanceId))
          )[0]?.origin,
          instanceId: `${source.instanceId}-shiny`,
          shiny:
            source.rarity === "SSR" ||
            cards.some(card => consumed.has(card.instanceId) && card.shiny),
          isEvolved: true
        };
        setCards(current => [
          evolved,
          ...current.filter(card => !consumed.has(card.instanceId))
        ]);
        return evolved;
      }}
      onSetCustomImage={async (instanceId, imageUrl) => {
        record(`image:${instanceId}:${imageUrl}`);
        const card = cards.find(item => item.instanceId === instanceId)!;
        update(instanceId, {
          customImageUrl: imageUrl,
          image: imageUrl ? "/assets/card-back.png" : card.catalogueImage
        });
      }}
      onDiscard={async instanceId => {
        record(`discard:${instanceId}`);
        setCards(current =>
          current.filter(card => card.instanceId !== instanceId)
        );
      }}
      onDiscardMany={async instanceIds => {
        record(`discardMany:${instanceIds.length}`);
        setCards(current =>
          current.filter(card => !instanceIds.includes(card.instanceId))
        );
      }}
    />
  );
}
