import { createClient } from "@/utils/supabase/client";
import {
  invalidatePlayerSnapshots,
  cardFilterParam,
  type Card,
  type CataloguePage,
  type getCataloguePage
} from "@/lib/data/cards";
import { cardSearchTerms } from "@/lib/ui/card-search";
import type { PlayerCosmetics } from "@/components/styled-player-name";
import { reconcileSales, isRequestPrice } from "@/lib/ui/market-request-drafts";

export type MarketRequest = {
  id: string;
  buyerId: string;
  buyer: {
    pseudo: string;
    avatarUrl: string | null;
    profileStyle: PlayerCosmetics;
  };
  price: number;
  net: number;
  status: "open" | "filled" | "cancelled" | "expired";
  refundPending: boolean;
  expiresAt: string;
  createdAt: string;
  mine: boolean;
  saleId: string | null;
  demand?: number;
  lockedCount?: number;
  competing?: number | null;
  ownedCount?: number;
  paused?: boolean;
  renewable?: boolean;
  cancelOnAcquisition?: boolean;
  card: Card & { isEvolved: boolean };
  copies: { id: string; obtainedAt: string; isMystery?: boolean }[];
};
export type AlertFilters = {
  rarities: string[];
  excluded: string[];
  bestOnly: boolean;
  outbid: boolean;
};
export type RequestPage = {
  balance?: number;
  filters?: AlertFilters;
  opportunities?: { count: number; total: number };
  items: MarketRequest[];
  notificationsEnabled: boolean;
  categories?: string[];
  duplicatesOnly?: boolean;
  minimumPrice?: number;
  summary?: {
    byRarity?: Record<string, number>;
    reserved: number;
    open: number;
    filled: number;
    expired: number;
  };
};
export type MarketCounts = { auctions: number; requests: number };
async function call<T>(
  name: string,
  args: Record<string, unknown>,
  signal?: AbortSignal
): Promise<T> {
  const request = createClient().rpc(name, args);
  const { data, error } = await (signal
    ? request.abortSignal(signal)
    : request);
  if (error) throw new Error(error.message, { cause: error.details });
  return data as T;
}
export type CardRequestStatus = {
  eligible: boolean;
  requestedPrice: number | null;
  best: MarketRequest | null;
};
export const getCardRequestStatus = (
  id: string,
  rarity: Card["rarity"],
  shiny: boolean,
  evolved: boolean
) =>
  call<CardRequestStatus>("market_request_card_status", {
    p_card_id: id,
    p_rarity: rarity,
    p_shiny: shiny,
    p_evolved: evolved
  });
export const browseRequests = (
  args: Record<string, unknown> = {},
  signal?: AbortSignal
) => call<RequestPage>("browse_market_requests", args, signal);
export const getActiveRequestCount = () =>
  call<number>("get_active_market_request_count", {});
export const getMarketCounts = () =>
  call<MarketCounts>("get_market_counts", {});
export const getRequestOwnedCounts = (ids: string[]) =>
  call<Record<string, number>>("get_market_request_owned_counts", {
    p_card_ids: ids
  });
export async function getRequestBinderCards(
  binder: string,
  missing: boolean,
  {
    query = "",
    category = "",
    rarity = "",
    page = 1,
    pageSize = 24
  }: Parameters<typeof getCataloguePage>[0] = {}
): Promise<CataloguePage & { available?: number }> {
  const size = Math.min(1000, Math.max(1, Math.trunc(pageSize)));
  const result = await call<{
    items: Card[];
    total: number;
    available?: number;
  }>("get_market_request_binder_cards_page", {
    p_binder: binder,
    p_stable: process.env.NEXT_PUBLIC_STABLE_BINDERS_ENABLED === "true",
    p_query: cardSearchTerms(query).join(" "),
    p_category: cardFilterParam(category),
    p_rarity: cardFilterParam(rarity),
    p_missing: missing,
    p_offset: (Math.max(1, Math.trunc(page)) - 1) * size,
    p_limit: size
  });
  return {
    cards: result.items,
    total: result.total,
    available: result.available
  };
}
export async function getMissingRequestCataloguePage({
  query = "",
  category = "",
  rarity = "",
  page = 1,
  pageSize = 24
}: Parameters<typeof getCataloguePage>[0] = {}): Promise<CataloguePage> {
  const size = Math.min(60, Math.max(1, Math.trunc(pageSize)));
  const result = await call<{ items: Card[]; total: number }>(
    "get_missing_market_request_cards_page",
    {
      p_query: cardSearchTerms(query).join(" "),
      p_category: cardFilterParam(category),
      p_rarity: cardFilterParam(rarity),
      p_offset: (Math.max(1, Math.trunc(page)) - 1) * size,
      p_limit: size
    }
  );
  return { cards: result.items, total: result.total };
}
export const setRequestNotifications = (
  enabled: boolean,
  duplicates = false,
  minimum = 10,
  filters?: AlertFilters
) =>
  call<boolean>("set_market_request_notifications", {
    p_enabled: enabled,
    p_duplicates: duplicates,
    p_minimum: minimum,
    ...(filters && { p_filters: filters })
  });
export async function createRequest(
  card: Card & { isEvolved?: boolean },
  price: number,
  key: string
) {
  return call<string>("create_market_request", {
    p_card_id: card.id,
    p_price: price,
    p_client_key: key,
    p_shiny: !!card.shiny,
    p_evolved: !!card.isEvolved,
    p_rarity: card.rarity
  }).finally(() => invalidatePlayerSnapshots(["balance"]));
}
export type RequestDraft = {
  card: Card & { isEvolved?: boolean };
  price: string;
  key: string;
  missing?: boolean;
};
export async function createRequests(
  items: readonly RequestDraft[],
  autoCancel: boolean
) {
  if (items.some(item => !isRequestPrice(item.price)))
    throw new Error("INVALID_REQUEST");
  return call<string[]>("create_market_requests", {
    p_requests: items.map(({ card, price, key, missing }) => ({
      cancel_on_acquisition: autoCancel,
      require_missing: missing,
      card_id: card.id,
      price: Number(price),
      client_key: key,
      shiny: !!card.shiny,
      evolved: !!card.isEvolved,
      rarity: card.rarity
    }))
  }).finally(() => invalidatePlayerSnapshots(["balance"]));
}
export async function cancelRequest(id: string) {
  return call<MarketRequest["status"]>("cancel_market_request", {
    p_id: id
  }).finally(() => invalidatePlayerSnapshots(["balance"]));
}
export type RequestAction = "cancel" | "renew" | "edit" | "sell";
export type SelectedRequest = {
  request: MarketRequest;
  key: string;
  copyId?: string;
};
export async function applyRequestAction(
  action: RequestAction,
  items: SelectedRequest[],
  nextPrice?: number,
  allowLast = false,
  confirmedMystery: readonly string[] = []
) {
  try {
    if (action === "sell")
      return await call<number>("sell_request_copies", {
        p_sales: items.map(({ request, copyId }) => ({
          id: request.id,
          price: request.price,
          copy_id: copyId,
          confirmed_mystery: copyId && confirmedMystery.includes(copyId) ? copyId : undefined
        })),
        p_allow_last: allowLast
      });
    return await call<number>("manage_market_requests", {
      p_action: action,
      p_items: items.map(({ request, key }) => ({
        id: request.id,
        price: request.price,
        next_price: nextPrice,
        key
      }))
    });
  } finally {
    invalidatePlayerSnapshots(
      action === "sell" ? ["balance", "collection"] : ["balance"]
    );
  }
}
export type PricePoint = { amount: number; date: string; request: boolean };
export const cardSales = (card: RequestDraft["card"]) =>
  call<PricePoint[]>("market_card_sales", {
    p_card: card.id,
    p_rarity: card.rarity,
    p_shiny: !!card.shiny,
    p_evolved: !!card.isEvolved
  });

export type RequestQuotes = Record<
  string,
  { best: number | null; issue: string | null }
>;
export function requestQuotes(
  items: RequestDraft[],
  autoCancel: boolean,
  signal?: AbortSignal
) {
  return call<RequestQuotes>(
    "market_request_quotes",
    {
      p_items: items.map(({ card, key, missing }) => ({
        id: card.id,
        key,
        rarity: card.rarity,
        shiny: !!card.shiny,
        evolved: !!card.isEvolved,
        missing: autoCancel && !!missing
      }))
    },
    signal
  );
}
export async function draftStorageKey(scope: string) {
  const { data } = await createClient().auth.getSession();
  return data.session
    ? "yk:market-draft:" + data.session.user.id + ":" + scope
    : undefined;
}
export async function refreshSales(
  items: SelectedRequest[],
  signal?: AbortSignal
) {
  const page = await browseRequests(
    {
      p_options: {
        bulk: true,
        skipCategories: true,
        duplicates: true,
        ids: items.map(i => i.request.id)
      },
      p_limit: items.length
    },
    signal
  );
  return { ...reconcileSales(items, page.items), balance: page.balance };
}
