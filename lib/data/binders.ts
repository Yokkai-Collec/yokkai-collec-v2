import { createClient } from "@/utils/supabase/client";
import { readRequest } from "@/lib/data/read-request";
import type { CardBinder } from "@/lib/ui/binder-identity";

export const stableBindersEnabled = () => process.env.NEXT_PUBLIC_STABLE_BINDERS_ENABLED === "true";

export type FavoriteConflict = {
  license: string;
  candidates: { binderKey: string; license: string; origin: "series" | "source"; category?: string; total?: number }[];
};

// Binder metadata is public catalogue data, identical for every player. Keep it
// per card for a few minutes so collection, catalogue and profile refreshes stop
// asking for the same cards again (the most frequent RPC in production).
// Editorial catalogue changes reach open tabs within this delay.
export const BINDER_METADATA_TTL_MS = 5 * 60_000;
const binderMetadata = new Map<string, { binders: CardBinder[]; expires: number }>();
const readBatch = (batch:string[]) => readRequest(signal =>
  createClient().rpc("get_card_binder_metadata", {p_card_ids:batch}).abortSignal(signal));
const pendingBatches = new Map<string,ReturnType<typeof readBatch>>();

function sharedBatch(batch:string[]) {
  const key=JSON.stringify(batch.slice().sort());
  const pending=pendingBatches.get(key);
  if(pending) return pending;
  const request=readBatch(batch).finally(()=>pendingBatches.delete(key));
  pendingBatches.set(key,request);
  return request;
}

export async function withBinderMetadata<T extends { id: string }>(cards: T[], includeLegacy = false): Promise<(T & { binders?: CardBinder[] })[]> {
  if ((!stableBindersEnabled() && !includeLegacy) || !cards.length) return cards;
  const now = Date.now();
  if (binderMetadata.size > 5000)
    for (const [id, entry] of binderMetadata) if (entry.expires <= now) binderMetadata.delete(id);
  const byId = new Map<string, CardBinder[]>();
  const ids: string[] = [];
  for (const id of new Set(cards.map(card => card.id))) {
    const cached = binderMetadata.get(id);
    if (cached && cached.expires > now) byId.set(id, cached.binders);
    else ids.push(id);
  }
  try {
    for (let i = 0; i < ids.length; i += 500) {
      const batch = ids.slice(i, i + 500);
      const { data, error } = await sharedBatch(batch);
      // Binders only enrich the cards: a failed lookup must never hide the collection.
      if (error) { console.warn("Binder metadata unavailable", error); return cards; }
      for (const row of (data ?? []) as { card_id: string; binders: CardBinder[] }[]) byId.set(row.card_id, row.binders);
      // Cards without any binder are cached too, as an empty list.
      const expires = Date.now() + BINDER_METADATA_TTL_MS;
      for (const id of batch) binderMetadata.set(id, { binders: byId.get(id) ?? [], expires });
    }
  } catch (error) {
    // readRequest rejects on network/deadline errors rather than returning error.
    console.warn("Binder metadata unavailable", error);
    return cards;
  }
  return cards.map(card => ({ ...card, binders: byId.get(card.id) ?? [] }));
}

export async function resolveBinderFavorite(license: string, binderKeys: string[]): Promise<void> {
  const { error } = await createClient().rpc("resolve_binder_favorite", { p_license: license, p_binder_keys: binderKeys });
  if (error) throw new Error("Couldn't resolve this favorite. Please try again.");
}
