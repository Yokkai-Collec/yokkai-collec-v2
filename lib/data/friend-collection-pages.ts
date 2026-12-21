import type {
  CollectionPage,
  CollectionPagesAdapter,
  ServerCopy
} from "@/lib/data/collection-pages";
import { readRequest } from "@/lib/data/read-request";
import { createClient } from "@/utils/supabase/client";

export function friendPages(owner: string) {
  const running = new Map<string, AbortController>();
  async function load<T>(
    slot: string,
    name: string,
    args: Record<string, unknown>
  ) {
    running.get(slot)?.abort();
    const controller = new AbortController();
    running.set(slot, controller);
    try {
      const { data, error } = await readRequest(signal =>
        createClient()
          .rpc(name, { p_friend_id: owner, ...args })
          .abortSignal(AbortSignal.any([signal, controller.signal]))
      );
      if (error || !data)
        throw new Error(error?.message ?? "COLLECTION_PAGE_INVALID");
      return data as T;
    } finally {
      if (running.get(slot) === controller) running.delete(slot);
    }
  }
  const copies = (ids: string[], key?: string) =>
    load<ServerCopy[]>(
      key ? "detail" : "binder",
      "get_friend_collection_copies",
      { p_card_ids: ids, p_key: key ?? null }
    );
  const adapter: CollectionPagesAdapter = {
    visitor: true,
    page: async (filters, { offset, limit, preferred }) => {
      // Only send bounded, well-formed public copy preferences for this profile.
      const choices = Object.entries(preferred ?? {})
        .filter(
          ([key, id]) =>
            /^[0-9a-f-]{36}:(C|R|SR|SSR|LR):(normal|shiny|evolved)$/i.test(
              key
            ) && /^[0-9a-f-]{36}$/i.test(id)
        )
        .slice(-128);
      const page = await load<CollectionPage>(
        "grid",
        "get_friend_collection_page",
        {
          p_filters: { ...filters, preferred: Object.fromEntries(choices) },
          p_offset: offset ?? 0,
          p_limit: limit
        }
      );

      return page;
    },
    async enrichPage(page) {
      const { withBinderMetadata } = await import("@/lib/data/binders");
      const cards = await withBinderMetadata(page.groups.map(g => g.copies[0]));
      return {
        ...page,
        groups: page.groups.map((group, i) => ({
          ...group,
          copies: [cards[i]]
        }))
      };
    },
    groupCopies: key => copies([key.split(":")[0]], key),
    ownedCopies: ids => copies(ids),
    // Global counters travel with the grid and album progress with the public binder.
    counts: async () => null,
    licenseCopies: async () => null
  };
  return {
    adapter,
    dispose() {
      for (const request of running.values()) request.abort();
      running.clear();
    }
  };
}
