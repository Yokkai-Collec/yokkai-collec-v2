import type { CollectedCard, PaniniAlbumCardPage } from "@/lib/data/cards";
import type {
  CollectionPagesAdapter,
  ServerCopy
} from "@/lib/data/collection-pages";
import type { CollectionFilters } from "@/lib/ui/collection-filter";

const PAGE_SIZE = 60;
const cancelled = () => new Error("SELECTION_CANCELLED");

export function selectableCopies<
  T extends CollectedCard & { frozen?: boolean }
>(copies: T[], isFrozen: (id: string) => boolean): T[] {
  return copies.filter(
    copy => !copy.locked && !copy.frozen && !isFrozen(copy.instanceId)
  );
}

// Fetch bounded pages only on All; a failed read never selects a silent subset.
export async function loadCollectionSelection(
  adapter: CollectionPagesAdapter,
  filters: CollectionFilters,
  active: () => boolean
): Promise<ServerCopy[]> {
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
