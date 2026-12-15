import { getCollectionOwnedCopies } from "@/lib/data/collection-pages";
import type { TradeOffer } from "@/lib/data/trades";
import { tradeOwnershipIndex } from "@/lib/ui/trade-ownership";

function isActiveTrade(offer: TradeOffer) {
  return offer.status === "pending" || offer.status === "quarantined";
}

async function getTradeOfferOwnership(offers: TradeOffer[]) {
  const cardIds = [
    ...new Set(
      offers.flatMap(offer =>
        isActiveTrade(offer)
          ? (offer.incoming ? offer.offeredCards : offer.requestedCards).map(
              card => card.id
            )
          : []
      )
    )
  ];
  const batches = [];
  for (let offset = 0; offset < cardIds.length; offset += 100) {
    batches.push(
      getCollectionOwnedCopies(cardIds.slice(offset, offset + 100)).catch(
        () => null
      )
    );
  }
  const copies = await Promise.all(batches);
  return tradeOwnershipIndex(copies.flatMap(batch => batch ?? [])).variants;
}

export async function withTradeOfferOwnership(
  offers: TradeOffer[],
  enriched: Promise<TradeOffer[]>
) {
  const [items, receivedOwnership] = await Promise.all([
    enriched,
    getTradeOfferOwnership(offers)
  ]);
  return items.map(offer =>
    isActiveTrade(offer) ? { ...offer, receivedOwnership } : offer
  );
}
