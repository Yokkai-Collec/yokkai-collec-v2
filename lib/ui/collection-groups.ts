import type { CollectedCard } from "@/lib/data/cards";

export type CollectionGroup = {
  key: string;
  copyCount?: number;
  firstLrCopy?: import("@/lib/data/first-lr-copies").FirstLrCopySource | null;
  cards: CollectedCard[];
  representative: CollectedCard;
  firstObtainedAt: string;
  isFirstOwner: boolean;
};

export const collectionGroupKey = (
  card: Pick<CollectedCard, "id" | "rarity" | "shiny"> & { isEvolved?: boolean }
) =>
  `${card.id}:${card.rarity}:${card.isEvolved ? "evolved" : card.shiny && card.rarity !== "LR" ? "shiny" : "normal"}`;

const newestFirst = (a: CollectedCard, b: CollectedCard) =>
  Date.parse(b.obtainedAt) - Date.parse(a.obtainedAt) ||
  a.instanceId.localeCompare(b.instanceId);

export function groupCollection(
  cards: CollectedCard[],
  preferred: Readonly<Record<string, string>> = {},
  keyFor: (card: CollectedCard) => string = collectionGroupKey
): CollectionGroup[] {
  const groups = new Map<string, CollectedCard[]>();
  for (const card of cards) {
    const key = keyFor(card);
    const copies = groups.get(key);
    if (copies) copies.push(card);
    else groups.set(key, [card]);
  }
  return [...groups].map(([key, copies]) => {
    const ordered = copies.sort(newestFirst);
    return {
      key,
      cards: ordered,
      representative:
        ordered.find(card => card.instanceId === preferred[key]) ??
        (preferred[key] ? ordered.find(card => card.shiny) : undefined) ??
        ordered.find(card => card.customImageUrl) ??
        ordered[0],
      firstObtainedAt: ordered[ordered.length - 1].obtainedAt,
      isFirstOwner: ordered.some(
        card => card.rarity === "LR" && card.isFirstOwner
      )
    };
  });
}

export function withEditionOrigins(
  cards: CollectedCard[],
  origins?: ReadonlyMap<string, NonNullable<CollectedCard["mysteryEdition"]>>
) {
  if (!origins?.size) return cards;
  return cards.map(card => {
    const origin = origins.get(card.instanceId);
    return origin ? { ...card, mysteryEdition: origin } : card;
  });
}

export function tradePickerKey(card: CollectedCard) {
  return card.mysteryEdition
    ? "edition:" + card.instanceId
    : collectionGroupKey(card);
}

export function groupTradeCards(
  cards: CollectedCard[],
  editions?: ReadonlySet<string> | null
): CollectionGroup[] {
  return groupCollection(cards, {}, card =>
    // Until verification succeeds, never hide one copy behind another.
    editions === null || card.mysteryEdition || editions?.has(card.instanceId)
      ? `edition:${card.instanceId}`
      : `${collectionGroupKey(card)}:${card.cosmetics?.finish ?? ""}:${card.cosmetics?.animation ?? ""}:${card.cosmetics?.filter ?? ""}`
  );
}

// Preserve special editions first, then Shiny copies and custom art.
export function preservationOrder(cards: CollectedCard[]): CollectedCard[] {
  return [...cards].sort(
    (a, b) =>
      Number(!!a.mysteryEdition) - Number(!!b.mysteryEdition) ||
      Number(a.shiny) - Number(b.shiny) ||
      Number(!!a.customImageUrl) - Number(!!b.customImageUrl) ||
      Date.parse(a.obtainedAt) - Date.parse(b.obtainedAt) ||
      a.instanceId.localeCompare(b.instanceId)
  );
}

export function consumableCopies(
  cards: CollectedCard[],
  isFrozen: (instanceId: string, copy: CollectedCard) => boolean
): CollectedCard[] {
  return preservationOrder(
    cards.filter(card => !isFrozen(card.instanceId, card))
  );
}

export function consumptionPlan(
  cards: CollectedCard[],
  quantity: number,
  isFrozen: (instanceId: string) => boolean
): CollectedCard[] {
  return consumableCopies(cards, isFrozen).slice(0, Math.max(0, quantity));
}

export function selectGroupQuantity(
  current: ReadonlySet<string>,
  cards: CollectedCard[],
  quantity: number
): Set<string> {
  const groupIds = new Set(cards.map(card => card.instanceId));
  const next = new Set([...current].filter(id => !groupIds.has(id)));
  for (const card of consumptionPlan(cards, quantity, () => false))
    next.add(card.instanceId);
  return next;
}

export function pruneUnavailableSelection(
  current: ReadonlySet<string>,
  cards: CollectedCard[]
) {
  const available = new Set(cards.map(card => card.instanceId));
  const selected = new Set([...current].filter(id => available.has(id)));
  return { selected, removed: [...current].filter(id => !available.has(id)) };
}
