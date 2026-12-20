import type { CollectedCard, PaniniAlbumCardPage } from "@/lib/data/cards";
import type {
  CollectionPagesAdapter,
  ServerCopy
} from "@/lib/data/collection-pages";
import type { CollectionFilters } from "@/lib/ui/collection-filter";
import { collectionGroupKey } from "@/lib/ui/collection-groups";

const PAGE_SIZE = 60;
const cancelled = () => new Error("SELECTION_CANCELLED");

export function selectableCopies<
  T extends CollectedCard & { frozen?: boolean }
>(copies: T[], isFrozen: (id: string) => boolean): T[] {
  return copies.filter(
    copy => !copy.locked && !copy.frozen && !isFrozen(copy.instanceId)
  );
}

export function unlockableCopies<
  T extends CollectedCard & { frozen?: boolean }
>(copies: T[], isFrozen: (id: string) => boolean): T[] {
  return copies.filter(
    copy => copy.locked && !copy.frozen && !isFrozen(copy.instanceId)
  );
}

// Fetch bounded pages only on All; a failed read never selects a silent subset.
export async function loadCollectionSelection(
  adapter: CollectionPagesAdapter,
  filters: CollectionFilters,
  active: () => boolean
): Promise<ServerCopy[]> {
  if (adapter.selection) {
    const result = await adapter.selection(filters);
    if (!active()) throw cancelled();
    if (result) return result;
  }
  const copies = new Map<string, ServerCopy>();
  let after: string | null = null;
  let offset = 0;
  do {
    if (!active()) throw cancelled();
    const page = await adapter.page(filters, {
      after,
      offset,
      limit: PAGE_SIZE
    });
    if (!active()) throw cancelled();
    if (!page || (!page.groups.length && offset < page.total))
      throw new Error("COLLECTION_PAGE_INVALID");
    for (const group of page.groups)
      for (const copy of group.copies) copies.set(copy.instanceId, copy);
    offset += page.groups.length;
    if (offset >= page.total) break;
    if (page.next && page.next === after)
      throw new Error("COLLECTION_PAGE_INVALID");
    after = page.next;
  } while (true);
  return [...copies.values()];
}

export async function loadBinderSelection<T extends CollectedCard>(
  loadPage: (page: number, pageSize: number) => Promise<PaniniAlbumCardPage>,
  loadCopies: (ids: string[]) => Promise<T[] | null>,
  active: () => boolean
): Promise<T[]> {
  const copies = new Map<string, T>();
  let offset = 0;
  for (let page = 1; ; page++) {
    if (!active()) throw cancelled();
    const result = await loadPage(page, PAGE_SIZE);
    if (!active()) throw cancelled();
    if (!result.items.length && offset < result.total)
      throw new Error("COLLECTION_PAGE_INVALID");
    const ids = result.items.filter(card => card.owned).map(card => card.id);
    if (ids.length) {
      const owned = await loadCopies(ids);
      if (!active()) throw cancelled();
      if (!owned) throw new Error("COLLECTION_PAGE_INVALID");
      for (const copy of owned) copies.set(copy.instanceId, copy);
    }
    offset += result.items.length;
    if (offset >= result.total) break;
  }
  return [...copies.values()];
}

export function duplicateCopies<T extends CollectedCard>(copies: T[]): T[] {
  const counts = new Map<string, number>();
  for (const copy of copies) {
    const key = collectionGroupKey(copy);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return copies.filter(copy => (counts.get(collectionGroupKey(copy)) ?? 0) > 1);
}

export type BinderDuplicates = {
  page: PaniniAlbumCardPage;
  copies: CollectedCard[];
};

// Duplicate membership is computed from all owned copies before pagination.
// The same catalogue card can have a duplicated normal variant and one unique
// Shiny/Infinity variant: the unique copy must stay out of the selection.
export async function loadBinderDuplicates(
  loadPage: (page: number, pageSize: number) => Promise<PaniniAlbumCardPage>,
  loadCopies: (ids: string[]) => Promise<CollectedCard[] | null>,
  active: () => boolean,
  loadAll?: () => Promise<CollectedCard[] | null>
): Promise<BinderDuplicates> {
  if (loadAll) {
    const all = await loadAll();
    if (!active()) throw cancelled();
    if (all) {
      // Retain full-binder counters even when only duplicated cards are shown.
      const metadata = await loadPage(1, 1);
      if (!active()) throw cancelled();
      const copies = duplicateCopies(all);
      const unique = new Map<string, CollectedCard>();
      for (const card of copies) unique.set(card.id, card);
      return {
        copies,
        page: {
          binderTotal: metadata.binderTotal,
          binderOwned: metadata.binderOwned,
          ...(metadata.prestige ? { prestige: metadata.prestige } : {}),
          items: Array.from(unique.values(), card => ({
            ...card,
            owned: true
          })),
          total: unique.size
        }
      };
    }
  }
  const items: PaniniAlbumCardPage["items"] = [];
  let metadata: Pick<
    PaniniAlbumCardPage,
    "binderTotal" | "binderOwned" | "prestige"
  > = {};
  const all = await loadBinderSelection(
    async (page, size) => {
      const result = await loadPage(page, size);
      items.push(...result.items);
      if (page === 1)
        metadata = {
          binderTotal: result.binderTotal,
          ...(result.prestige ? { prestige: result.prestige } : {}),
          binderOwned: result.binderOwned
        };
      return result;
    },
    loadCopies,
    active
  );
  const copies = duplicateCopies(all);
  const ids = new Set(copies.map(copy => copy.id));
  const matching = items.filter(card => ids.has(card.id));
  return {
    page: { ...metadata, items: matching, total: matching.length },
    copies
  };
}
