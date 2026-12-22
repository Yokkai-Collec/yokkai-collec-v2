import { useSyncExternalStore } from "react";
import { startVisiblePolling } from "@/lib/ui/visible-polling";

// A single visibility-aware clock, subscribed only by countdowns on screen.
let now: number | undefined;
const listeners = new Set<() => void>();
let stop: (() => void) | undefined;
function subscribe(callback: () => void) {
  listeners.add(callback);
  if (!stop)
    stop = startVisiblePolling(() => {
      now = Date.now();
      for (const listener of listeners) listener();
    }, 1000);
  return () => {
    listeners.delete(callback);
    if (!listeners.size) {
      stop?.();
      stop = undefined;
      now = undefined;
    }
  };
}
export function useMarketClock() {
  return useSyncExternalStore(
    subscribe,
    () => now,
    () => undefined
  );
}
