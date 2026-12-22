import type { Rarity } from "@/lib/data/cards";
import type { AuctionData, MarketPage, MarketQuery } from "@/lib/data/market";

export type MarketReturn = {
  section: "browse" | "mine";
  mineTab: "all" | "mine" | "won" | "sales" | "unsold";
  query: string;
  rarity: Rarity[];
  category: string;
  variants?: ("shiny" | "firstCopy")[];
  sort: "end" | "asc" | "desc" | "popular";
  limit: number;
  scrollY: number;
  anchorId: string;
  anchorTop: number;
  savedAt: number;
};

const storageKey = "yokkai:market:return:v1";
let memory: MarketReturn | null = null;
let encoded: string | null = null;
export type MarketReturnContent = {
  viewerId: string;
  items: AuctionData[];
  page: MarketPage;
};
let contentMemory: { savedAt: number; content: MarketReturnContent } | null =
  null;

export function readMarketReturnContent(
  value: MarketReturn | null | undefined,
  viewerId?: string
) {
  if (
    !value ||
    !viewerId ||
    contentMemory?.savedAt !== value.savedAt ||
    contentMemory.content.viewerId !== viewerId ||
    Date.now() - value.savedAt > 30 * 60_000
  )
    return null;
  return contentMemory.content;
}

/** Capture only on entry/reactivation, never while navigating away from the list. */
export function createMarketReturnStore() {
  let snapshot: MarketReturn | null | undefined;
  let initialized = false;
  return {
    getSnapshot: () => {
      if (!initialized) {
        snapshot = readMarketReturn();
        initialized = true;
      }
      return snapshot;
    },
    getServerSnapshot: () => undefined,
    subscribe: (listener: () => void) => {
      snapshot = readMarketReturn();
      initialized = true;
      listener();
      return () => {
        initialized = false;
      };
    }
  };
}

export function readMarketReturn(): MarketReturn | null {
  if (typeof window === "undefined") return null;
  try {
    const stored = window.sessionStorage.getItem(storageKey);
    if (stored !== encoded) {
      memory = stored ? JSON.parse(stored) : null;
      encoded = stored;
    }
  } catch {
    // Keep navigation working when storage is unavailable.
  }
  return validReturn(memory);
}

function validReturn(value: MarketReturn | null) {
  if (
    !value ||
    !["browse", "mine"].includes(value.section) ||
    !["all", "mine", "won", "sales", "unsold"].includes(value.mineTab) ||
    !["end", "asc", "desc", "popular"].includes(value.sort) ||
    typeof value.query !== "string" ||
    typeof value.category !== "string" ||
    !Array.isArray(value.rarity) ||
    !value.rarity.every(rarity =>
      ["C", "R", "SR", "SSR", "LR"].includes(rarity)
    ) ||
    (value.variants !== undefined &&
      (!Array.isArray(value.variants) ||
        !value.variants.every(
          variant => variant === "shiny" || variant === "firstCopy"
        ))) ||
    !Number.isInteger(value.limit) ||
    value.limit < 100 ||
    value.limit > 1000 ||
    !Number.isFinite(value.scrollY) ||
    value.scrollY < 0 ||
    typeof value.anchorId !== "string" ||
    !Number.isFinite(value.anchorTop) ||
    !Number.isFinite(value.savedAt) ||
    Date.now() - value.savedAt < 0 ||
    Date.now() - value.savedAt > 30 * 60_000
  )
    return null;
  return value;
}

type BlackMarketReturn = MarketReturn & {
  viewerId: string;
  editionId: string;
  last: boolean;
  personal: boolean;
};

const blackMarketKey = "yokkai:black-market:return:v1";
let blackMarketMemory: BlackMarketReturn | null = null;

export function rememberBlackMarketReturn(value: BlackMarketReturn) {
  blackMarketMemory = value;
  try {
    window.sessionStorage.setItem(blackMarketKey, JSON.stringify(value));
  } catch {
    // Navigation still works in this tab when storage is disabled.
  }
}

// Consume on mount, so a reset or a later visit from Events starts clean.
export function clearBlackMarketReturn(value: BlackMarketReturn) {
  if (
    readBlackMarketReturn(value.viewerId, value.editionId)?.savedAt !==
    value.savedAt
  )
    return;
  blackMarketMemory = null;
  try {
    window.sessionStorage.removeItem(blackMarketKey);
  } catch {
    // Nothing else to clear when storage is disabled.
  }
}

export function readBlackMarketReturn(viewerId?: string, editionId?: string) {
  if (!viewerId || !editionId || typeof window === "undefined") return null;
  let value = blackMarketMemory;
  try {
    const stored = window.sessionStorage.getItem(blackMarketKey);
    value = stored ? JSON.parse(stored) : null;
  } catch {
    // Fall back to the last navigation in memory.
  }
  if (
    !value ||
    value.viewerId !== viewerId ||
    value.editionId !== editionId ||
    value.section !== "browse" ||
    typeof value.last !== "boolean" ||
    typeof value.personal !== "boolean" ||
    !validReturn(value)
  )
    return null;
  return value;
}

export function rememberMarketReturn(
  value: MarketReturn,
  content?: MarketReturnContent
) {
  memory = value;
  contentMemory = content ? { savedAt: value.savedAt, content } : null;
  encoded = JSON.stringify(value);
  try {
    window.sessionStorage.setItem(storageKey, encoded);
  } catch {
    // In-memory fallback still supports Back in this tab.
  }
}

export function marketReturnQuery(value: MarketReturn): MarketQuery {
  return {
    query: value.query,
    rarity: value.rarity,
    category: value.category,
    sort: value.section === "browse" ? value.sort : "end",
    section: value.section === "browse" ? "active" : value.mineTab
  };
}

/** Wait for the returned grid's layout; never fight a player's own scrolling. */
export function restoreMarketScroll(
  value: MarketReturn,
  root: HTMLElement,
  done: () => void
) {
  // A return is not a new page entrance. The template's scale/fade would move
  // every anchor while we measure it and make the restored list visibly drift.
  const transition = root.closest?.<HTMLElement>(".yk-page-transition");
  if (transition) transition.style.animation = "none";
  let frame = 0;
  let settleTimer: number | undefined;
  let stopped = false;
  const cleanup = () => {
    stopped = true;
    window.cancelAnimationFrame(frame);
    window.clearTimeout(timeout);
    window.clearTimeout(settleTimer);
    observer.disconnect();
    for (const event of ["wheel", "touchstart", "pointerdown", "keydown"]) {
      window.removeEventListener(event, cancel, true);
    }
  };
  const cancel = () => {
    done();
    cleanup();
  };
  const restore = (final = false) => {
    if (stopped) return;
    const anchor = [
      ...root.querySelectorAll<HTMLElement>("[data-market-auction]")
    ].find(node => node.dataset.marketAuction === value.anchorId);
    const target = Math.max(
      0,
      anchor
        ? window.scrollY + anchor.getBoundingClientRect().top - value.anchorTop
        : value.scrollY
    );
    const max = Math.max(
      0,
      document.documentElement.scrollHeight - window.innerHeight
    );
    // A found anchor proves the returned content is present. Near the bottom,
    // its hover lift (or a shorter viewport/list) can put the saved offset just
    // beyond the scroll limit: clamp immediately rather than waiting at zero.
    if (!anchor && max + 1 < target && !final) return;
    const top = Math.min(target, max);
    if (Math.abs(window.scrollY - top) > 1) {
      window.scrollTo({ top, behavior: "instant" });
    }
    window.clearTimeout(settleTimer);
    if (final) {
      done();
      cleanup();
      return;
    }
    // Back/forward navigation may apply native scroll or focus restoration
    // after the grid commit. Verify once it settles, retrying only if moved.
    settleTimer = window.setTimeout(() => {
      if (Math.abs(window.scrollY - top) <= 1) {
        done();
        cleanup();
      } else schedule();
    }, 120);
  };
  const schedule = () => {
    window.cancelAnimationFrame(frame);
    frame = window.requestAnimationFrame(() => restore());
  };
  const observer = new ResizeObserver(schedule);
  observer.observe(root);
  const timeout = window.setTimeout(() => restore(true), 3000);
  for (const event of ["wheel", "touchstart", "pointerdown", "keydown"]) {
    window.addEventListener(event, cancel, { capture: true, passive: true });
  }
  // The caller runs in a layout effect: restore before the first paint, then
  // repeat before the next paint if the router's own layout effects moved it.
  restore();
  if (!stopped) frame = window.requestAnimationFrame(() => restore());
  return cleanup;
}
