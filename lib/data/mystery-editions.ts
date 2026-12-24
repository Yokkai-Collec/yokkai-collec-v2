"use client";

import { createClient } from "@/utils/supabase/client";

export type EditionOrigin = { closedAt: string; participants: number | null };
// undefined = ordinary copy, null = unable to verify. Fusion must distinguish them.
type Result = EditionOrigin | undefined | null;
type Resolver = (result: Result) => void;

function makeLookup(listings: boolean) {
  const cache = new Map<string, Promise<Result>>();
  const queue = new Map<string, Resolver>();
  async function flush() {
    const batch = new Map(queue);
    queue.clear();
    const ids = [...batch.keys()];
    for (let i = 0; i < ids.length; i += 500) {
      const keys = ids.slice(i, i + 500);
      const results = new Map<string, EditionOrigin>();
      let ok = false;
      try {
        const { data, error } = await createClient().rpc(
          "get_mystery_special_editions",
          {
            p_ids: keys,
            p_listings: listings
          }
        );
        if (!error && Array.isArray(data)) {
          for (const { id, closedAt, participants } of data) {
            if (
              Number.isInteger(participants) &&
              participants >= 100 &&
              Number.isFinite(Date.parse(closedAt))
            )
              results.set(id, { closedAt, participants });
          }
          ok = true;
        }
      } catch {
        // A missing connection must not block ordinary cards.
      }
      for (const id of keys) {
        if (!ok) cache.delete(id);
        batch.get(id)?.(ok ? results.get(id) : null);
      }
    }
  }

  return (id: string) => {
    const hit = cache.get(id);
    if (hit) return hit;
    const pending = new Promise<Result>(resolve => {
      queue.set(id, resolve);
      if (queue.size === 1) setTimeout(() => void flush(), 0);
    });
    if (cache.size >= 3000) cache.delete(cache.keys().next().value!);
    cache.set(id, pending);
    return pending;
  };
}

const copy = makeLookup(false);
const listing = makeLookup(true);
export function lookupEdition(id: string, isListing: boolean) {
  return isListing ? listing(id) : copy(id);
}
