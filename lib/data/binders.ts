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
// Share each pending card even when two visible grids overlap only partly.
const pendingCards = new Map<string, Promise<void>>();

async function ensureMetadata(ids: string[]) {
  const waiting = new Set<Promise<void>>();
  const missing: string[] = [];
  const now = Date.now();
  for (const id of ids) {
    if ((binderMetadata.get(id)?.expires ?? 0) > now) continue;
    const pending = pendingCards.get(id);
    if (pending) waiting.add(pending);
    else missing.push(id);
  }
  if (missing.length) {
    const request = readBatch(missing)
      .then(({ data, error }) => {
        if (error) throw error;
        const rows = new Map(
          ((data ?? []) as { card_id: string; binders: CardBinder[] }[]).map(
            row => [row.card_id, row.binders]
          )
        );
        const expires = Date.now() + BINDER_METADATA_TTL_MS;
        for (const id of missing)
          binderMetadata.set(id, { binders: rows.get(id) ?? [], expires });
      })
      .finally(() => {
        for (const id of missing) pendingCards.delete(id);
      });
    for (const id of missing) pendingCards.set(id, request);
    waiting.add(request);
  }
  await Promise.all(waiting);
}

export async function withBinderMetadata<T extends { id: string }>(
  cards: T[],
  includeLegacy = false
): Promise<(T & { binders?: CardBinder[] })[]> {
  if ((!stableBindersEnabled() && !includeLegacy) || !cards.length)
    return cards;
  const now = Date.now();
  if (binderMetadata.size > 5000)
    for (const [id, entry] of binderMetadata)
      if (entry.expires <= now) binderMetadata.delete(id);
  const ids = [...new Set(cards.map(card => card.id))].filter(
    id => (binderMetadata.get(id)?.expires ?? 0) <= now
  );
  try {
    for (let i = 0; i < ids.length; i += 500)
      await ensureMetadata(ids.slice(i, i + 500));
  } catch (error) {
    console.warn("Binder metadata unavailable", error);
    return cards;
  }
  return cards.map(card => ({
    ...card,
    binders: binderMetadata.get(card.id)?.binders ?? []
  }));
}

export async function resolveBinderFavorite(license: string, binderKeys: string[]): Promise<void> {
  const { error } = await createClient().rpc("resolve_binder_favorite", { p_license: license, p_binder_keys: binderKeys });
  if (error) throw new Error("Couldn't resolve this favorite. Please try again.");
}
