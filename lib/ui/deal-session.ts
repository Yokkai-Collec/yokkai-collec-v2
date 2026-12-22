const key = "yokkai:market:deal:v1";

export function clearDealSession() {
  try {
    window.sessionStorage.removeItem(key);
  } catch {
    /* Private browsing. */
  }
}

export function readDealSession(session: string): unknown {
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return;
    const value = JSON.parse(raw);
    if (value.session === session) return value.draft;
    clearDealSession();
  } catch {
    clearDealSession();
  }
}

export function saveDealSession(session: string, draft: unknown) {
  try {
    window.sessionStorage.setItem(key, JSON.stringify({ session, draft }));
  } catch {
    /* In-memory selection stays usable. */
  }
}
