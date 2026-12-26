import type {
  SelectedRequest,
  MarketRequest
} from "@/lib/data/market-requests";
import type { Card, getCataloguePage } from "@/lib/data/cards";

// Selling and managing existing orders retain their independent batch limit.
export const MAX_REQUEST_BATCH = 1000;
export const MAX_ACTIVE_REQUESTS = 250;

export function defaultSaleCopy(
  copies: MarketRequest["copies"],
  preferredId?: string
) {
  const preferred = copies.find(c => c.id === preferredId);
  if (preferred && !preferred.isMystery) return preferred.id;
  return (copies.find(c => !c.isMystery) ?? preferred ?? copies[0])?.id;
}

export function mysterySaleIds(items: SelectedRequest[]) {
  return items.flatMap(({ request, copyId }) =>
    copyId && request.copies.some(c => c.id === copyId && c.isMystery)
      ? [copyId]
      : []
  );
}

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
  signal: AbortSignal,
  pageSize = 60
): Promise<Card[]> {
  const cards = new Map<string, Card>();
  let total: number | undefined;
  let available: number | undefined;
  for (let page = 1; ; page++) {
    signal.throwIfAborted();
    const result = await loadPage({ ...filters, page, pageSize });
    signal.throwIfAborted();
    const count = (result as { available?: number }).available ?? result.total;
    if (count > MAX_REQUEST_BATCH) throw new Error("REQUEST_BATCH_TOO_LARGE");
    total ??= result.total;
    available ??= count;
    if (available !== count) throw new Error("REQUEST_CATALOGUE_CHANGED");
    if (result.total !== total) throw new Error("REQUEST_CATALOGUE_CHANGED");
    for (const card of result.cards) cards.set(card.id, card);
    if (page * pageSize >= total) break;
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

/** Never substitute a different copy or buyer without the seller choosing it. */
export function reconcileSales(
  items: SelectedRequest[],
  rows: MarketRequest[]
) {
  const offers = new Map(rows.map(row => [row.id, row]));
  const changes: { name: string; old: number; price?: number }[] = [];
  const next: SelectedRequest[] = [];
  for (const item of items) {
    const r = offers.get(item.request.id);
    const change = { name: item.request.card.name, old: item.request.price };
    if (
      !r ||
      r.status !== "open" ||
      r.mine ||
      (r.ownedCount ?? r.copies.length) < 2 ||
      !r.copies.some(c => c.id === item.copyId)
    ) {
      changes.push(change);
      continue;
    }
    if (item.request.price !== r.price)
      changes.push({ ...change, price: r.price });
    next.push({ ...item, request: r });
  }
  return { items: next, changes };
}
