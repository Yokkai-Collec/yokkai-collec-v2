import type { CollectedCard } from "@/lib/data/cards";
import type { EditionOrigin } from "@/lib/data/mystery-editions";

// Match the database's oldest auction, independent of the custom art choice.
export function evolutionEditions(
  cards: CollectedCard[],
  resolved?: ReadonlyMap<string, EditionOrigin>
) {
  return cards
    .flatMap(card => {
      const origin = card.mysteryEdition ?? resolved?.get(card.instanceId);
      return origin ? [{ id: card.instanceId, origin }] : [];
    })
    .sort(
      (a, b) =>
        Date.parse(a.origin.closedAt) - Date.parse(b.origin.closedAt) ||
        a.id.localeCompare(b.id)
    );
}

// The database inherits the first custom image in the validated copy order.
// Keep the preview, suggested selection and submitted order in agreement.
export function orderEvolutionCopies(
  copies: CollectedCard[],
  preferredInstanceId?: string | null
): CollectedCard[] {
  const imageSource =
    copies.find(
      card => card.instanceId === preferredInstanceId && card.customImageUrl
    ) ?? copies.find(card => card.customImageUrl);
  return imageSource
    ? [
        imageSource,
        ...copies.filter(card => card.instanceId !== imageSource.instanceId)
      ]
    : [...copies];
}
