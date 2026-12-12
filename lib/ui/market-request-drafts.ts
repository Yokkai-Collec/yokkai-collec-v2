import type { Card, getCataloguePage } from "@/lib/data/cards";

export const MAX_REQUEST_BATCH = 1000;
export function isRequestPrice(value: string): boolean {
  return (
    /^\d+$/.test(value) && Number(value) >= 10 && Number(value) <= 2147483647
  );
}
export function isRequestPriceInput(value: string): boolean {
  return /^\d{0,10}$/.test(value);
}

export async function collectRequestCards(
  loadPage: typeof getCataloguePage,
  filters: Parameters<typeof getCataloguePage>[0],
  signal: AbortSignal
): Promise<Card[]> {
  const cards = new Map<string, Card>();
  let total: number | undefined;
  let available: number | undefined;
  for (let page = 1; ; page++) {
    signal.throwIfAborted();
    const result = await loadPage({ ...filters, page, pageSize: 60 });
    signal.throwIfAborted();
    const count = (result as { available?: number }).available ?? result.total;
    if (count > MAX_REQUEST_BATCH) throw new Error("REQUEST_BATCH_TOO_LARGE");
    total ??= result.total;
    available ??= count;
    if (available !== count) throw new Error("REQUEST_CATALOGUE_CHANGED");
    if (result.total !== total) throw new Error("REQUEST_CATALOGUE_CHANGED");
    for (const card of result.cards) cards.set(card.id, card);
    if (page * 60 >= total) break;
    if (!result.cards.length) throw new Error("REQUEST_CATALOGUE_CHANGED");
  }
  if (cards.size !== total) throw new Error("REQUEST_CATALOGUE_CHANGED");
  const additions = [...cards.values()].filter(card => !requestedPrice(card));
  if (additions.length !== available)
    throw new Error("REQUEST_CATALOGUE_CHANGED");
  return additions;
}

export const requestedPrice = (card: Card & { requestedPrice?: number }) =>
  card.requestedPrice;
