// Market reads can outlive a timer tick. Wait for each read to finish, slow
// down idle tabs and coalesce visibility changes during slow requests.
export function startMarketPolling(
  refresh: () => Promise<void>,
  intervalMs: number
) {
  let stopped = false,
    busy = false,
    pending = false,
    timer: number | undefined;
  let lastAction = Date.now(),
    lastStart = 0;
  const run = async () => {
    window.clearTimeout(timer);
    if (stopped || document.hidden) return;
    if (busy) {
      pending = true;
      return;
    }
    busy = true;
    lastStart = Date.now();
    try {
      await refresh();
    } finally {
      busy = false;
      if (!stopped && !document.hidden) {
        const idle = Date.now() - lastAction >= 60000;
        timer = window.setTimeout(run, pending ? 0 : idle ? 60000 : intervalMs);
      }
      pending = false;
    }
  };
  const interact = () => {
    lastAction = Date.now();
    if (!busy && lastAction - lastStart >= intervalMs) void run();
  };
  const visibility = () => {
    lastAction = Date.now();
    void run();
  };
  document.addEventListener("visibilitychange", visibility);
  document.addEventListener("pointerdown", interact);
  document.addEventListener("keydown", interact);
  void run();
  return () => {
    stopped = true;
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", visibility);
    document.removeEventListener("pointerdown", interact);
    document.removeEventListener("keydown", interact);
  };
}

export function startVisiblePolling(
  refresh: (resumed: boolean) => void,
  intervalMs: number
) {
  let timer: number | undefined;
  const onVisibility = () => {
    window.clearInterval(timer);
    timer = undefined;
    if (document.hidden) return;
    refresh(true);
    timer = window.setInterval(() => {
      if (!document.hidden) refresh(false);
    }, intervalMs);
  };
  document.addEventListener("visibilitychange", onVisibility);
  onVisibility();
  return () => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", onVisibility);
  };
}

// A one-shot alarm independent of the display tick and the slower read poll.
// The caller replaces it whenever a bid moves the authoritative endsAt.
export function watchMysteryDeadline(
  endsAt: string | undefined,
  finish: () => Promise<boolean>,
  clockOffset = 0
) {
  const end = Date.parse(endsAt ?? "") - clockOffset;
  if (!Number.isFinite(end)) return () => {};
  let stopped = false;
  let busy = false;
  let timer: number | undefined;
  let retry = 1000;

  function stop() {
    stopped = true;
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", schedule);
  }
  function schedule() {
    window.clearTimeout(timer);
    if (stopped || busy || document.hidden) return;
    timer = window.setTimeout(run, Math.max(0, end - Date.now()));
  }
  async function run() {
    if (stopped || busy || document.hidden) return;
    if (Date.now() < end) return schedule();
    busy = true;
    try {
      if (await finish()) stop();
    } catch {
      // A network failure leaves the deadline pending. Retry below.
    } finally {
      busy = false;
      if (!stopped && !document.hidden) {
        timer = window.setTimeout(run, retry);
        retry = Math.min(5000, retry * 2);
      }
    }
  }
  document.addEventListener("visibilitychange", schedule);
  schedule();
  return stop;
}
