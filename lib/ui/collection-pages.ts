import { useEffect, useMemo, useState } from "react";
import type {
  CollectionCounts,
  CollectionPage,
  CollectionPagesAdapter,
  ServerCopy
} from "@/lib/data/collection-pages";
import type { CollectionFilters } from "@/lib/ui/collection-filter";

export type CollectionPagesSource = {
  adapter: CollectionPagesAdapter;
  initialCounts?: CollectionCounts;
  // Bumped after every mutation: pages, counters and copies are read again.
  version: number;
};

// A value stays usable only for the request it answered.
type Keyed<T> = { key: string; value: T };
const EMPTY_COPIES: ServerCopy[] = [];
function pick<T>(state: Keyed<T> | null, key: string, fallback: T) {
  return state?.key === key ? state.value : fallback;
}
// Private to one mounted collection, filter set and inventory revision.
// Share the pending read with navigation, discard failures immediately.
export function collectionPageReader(
  adapter: CollectionPagesAdapter,
  query: string
) {
  const { filters, pageSize } = JSON.parse(query);
  const cursors = new Map<number, string>();
  const pages = new Map<
    number,
    { until: number; request: Promise<CollectionPage | null> }
  >();
  return (page: number, preferred?: Record<string, string>) => {
    if (adapter.visitor)
      return adapter.page(filters, {
        preferred,
        offset: (page - 1) * pageSize,
        limit: pageSize
      });
    const hit = pages.get(page);
    if (hit && hit.until > Date.now()) return hit.request;
    const after = cursors.get(page);
    const request = adapter.page(filters, {
      after,
      offset: after ? 0 : (page - 1) * pageSize,
      limit: pageSize
    });
    const entry = { until: Infinity, request };
    pages.delete(page);
    pages.set(page, entry);
    if (pages.size > 4) pages.delete(pages.keys().next().value!);
    const discard = () => {
      if (pages.get(page) === entry) pages.delete(page);
    };
    void request.then(next => {
      if (!next) return discard();
      if (pages.get(page) !== entry) return;
      entry.until = Date.now() + 15_000;
      if (next.next) cursors.set(page + 1, next.next);
      else cursors.delete(page + 1);
    }, discard);
    return request;
  };
}

// #388: one page of groups at a time. Next/previous pages use the cursor of
// the page before; a direct jump uses an offset.
export function useCollectionPages(
  source: CollectionPagesSource | undefined,
  {
    filters,
    preferred,
    page,
    pageSize,
    loadGrid,
    ownedCardIds,
    license
  }: {
    filters: CollectionFilters;
    preferred?: Record<string, string>;
    page: number;
    pageSize: number;
    loadGrid: boolean;
    ownedCardIds: string[];
    license: string | null;
  }
) {
  const adapter = source?.adapter;
  const version = source?.version ?? 0;
  const initialCounts = version === 0 ? source?.initialCounts : undefined;
  const query = JSON.stringify({ filters, pageSize, version });
  const pageKey = `${query}|${page}`;
  const readPage = useMemo(
    () => adapter && collectionPageReader(adapter, query),
    [adapter, query]
  );
  const owned = ownedCardIds.join(",");
  const [result, setResult] = useState<Keyed<CollectionPage> | null>(null);
  const [failure, setFailure] = useState<Keyed<string> | null>(null);
  const [counts, setCounts] = useState<Keyed<CollectionCounts> | null>(null);
  const [ownedCopies, setOwnedCopies] = useState<Keyed<ServerCopy[]> | null>(
    null
  );
  const [licenseCopies, setLicenseCopies] = useState<Keyed<number> | null>(
    null
  );
  // Copies seen since the last mutation, so a selection can span pages.
  const [seen, setSeen] = useState<Keyed<Map<string, ServerCopy>> | null>(null);
  const remember = (copies: ServerCopy[]) =>
    setSeen(current => {
      const next = new Map(
        current?.key === String(version) ? current.value : undefined
      );
      for (const copy of copies) next.set(copy.instanceId, copy);
      return { key: String(version), value: next };
    });

  useEffect(() => {
    if (!readPage || !loadGrid) return;
    let active = true;
    const run = () =>
      // Read preferences on navigation. Picking a copy never reloads the grid.
      readPage(page, preferred).then(
        next => {
          if (!active || !next) return;
          setFailure(null);
          setResult({ key: pageKey, value: next });
          const show = (value: CollectionPage) => {
            const entries = value.groups.flatMap(group => group.copies);
            if (adapter?.visitor)
              setSeen({
                key: String(version),
                value: new Map(entries.map(copy => [copy.instanceId, copy]))
              });
            else remember(entries);
          };
          show(next);
          if (adapter?.enrichPage)
            void adapter.enrichPage(next).then(
              enriched => {
                if (active) {
                  setResult({ key: pageKey, value: enriched });
                  // Keep an explicit selection made during metadata loading.
                  remember(enriched.groups.flatMap(group => group.copies));
                }
              },
              () => {}
            );
        },
        error => {
          if (active)
            setFailure({
              key: pageKey,
              value: error instanceof Error ? error.message : "failed"
            });
        }
      );
    const timer =
      adapter?.visitor && filters.query.trim()
        ? setTimeout(run, 250)
        : undefined;
    if (timer === undefined) void run();
    return () => {
      active = false;
      clearTimeout(timer);
    };
    // remember only depends on version, already part of query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readPage, page, pageKey, loadGrid, adapter, filters.query]);

  useEffect(() => {
    if (
      !readPage ||
      !loadGrid ||
      result?.key !== pageKey ||
      !result.value.next ||
      typeof IntersectionObserver === "undefined"
    )
      return;
    const last = document.getElementById(
      "collection-cards-list"
    )?.lastElementChild;
    if (
      !last ||
      (navigator as Navigator & { connection?: { saveData?: boolean } })
        .connection?.saveData
    )
      return;
    const observer = new IntersectionObserver(
      entries => {
        if (document.hidden || !entries.some(entry => entry.isIntersecting))
          return;
        observer.disconnect();
        void readPage(page + 1).catch(() => undefined);
      },
      { rootMargin: "0px 0px 180px" }
    );
    observer.observe(last);
    return () => observer.disconnect();
  }, [readPage, loadGrid, result, pageKey, page]);

  useEffect(() => {
    if (!adapter || initialCounts) return;
    let active = true;
    void adapter.counts().then(
      next => {
        if (active && next) setCounts({ key: String(version), value: next });
      },
      () => undefined
    );
    return () => {
      active = false;
    };
  }, [adapter, version, initialCounts]);

  useEffect(() => {
    if (!adapter || !owned) return;
    let active = true;
    void adapter.ownedCopies(owned.split(",")).then(
      next => {
        if (active && next) {
          setOwnedCopies({ key: `${version}|${owned}`, value: next });
          remember(next);
        }
      },
      () => undefined
    );
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adapter, owned, version]);

  useEffect(() => {
    if (!adapter || !license) return;
    let active = true;
    void adapter.licenseCopies(license).then(
      next => {
        if (active && next !== null)
          setLicenseCopies({ key: `${version}|${license}`, value: next });
      },
      () => undefined
    );
    return () => {
      active = false;
    };
  }, [adapter, license, version]);

  const known = useMemo(
    () => pick(seen, String(version), new Map<string, ServerCopy>()),
    [seen, version]
  );
  if (!adapter) return null;
  const current = pick(result, pageKey, null);
  // Never render a page obtained for another filter set while a new search is
  // pending. Keeping it visible made results from the previous query look like
  // they belonged to the newly typed search. We still retain a previous page
  // when only the page number changes, which keeps normal pagination smooth.
  const latestForFilters = result?.key.startsWith(`${query}|`)
    ? result.value
    : null;
  return {
    page: adapter.visitor
      ? pick(failure, pageKey, "")
        ? null
        : current
      : (current ?? latestForFilters),
    counts:
      result?.value.counts ??
      initialCounts ??
      pick(
        counts,
        String(version),
        counts?.value ?? source?.initialCounts ?? null
      ),
    ownedCopies: owned
      ? pick(ownedCopies, `${version}|${owned}`, EMPTY_COPIES)
      : EMPTY_COPIES,
    licenseCopies: license
      ? pick(licenseCopies, `${version}|${license}`, 0)
      : 0,
    known,
    rememberCopies: remember,
    loading: !current && !pick(failure, pageKey, ""),
    error: pick(failure, pageKey, "")
  };
}

// Every copy of the open group, whatever the filters (detail, evolution).
export function useCollectionGroupCopies(
  source: CollectionPagesSource | undefined,
  key: string | null
) {
  const [copies, setCopies] = useState<Keyed<ServerCopy[]> | null>(null);
  const adapter = source?.adapter;
  const requestKey = `${source?.version ?? 0}|${key}`;
  useEffect(() => {
    if (!adapter || !key) return;
    let active = true;
    void adapter.groupCopies(key).then(
      next => {
        if (active && next) setCopies({ key: requestKey, value: next });
      },
      () => undefined
    );
    return () => {
      active = false;
    };
  }, [adapter, key, requestKey]);
  return pick(copies, requestKey, EMPTY_COPIES);
}
