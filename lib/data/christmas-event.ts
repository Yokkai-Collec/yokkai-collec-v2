import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/utils/supabase/client";
import { publishPlayerSnapshotInvalidation } from "@/lib/data/player-state";

export const christmasPreview = process.env.NEXT_PUBLIC_CHRISTMAS_PREVIEW === "true";
export const christmasEventUrl = "/events/christmas";
export const christmasPacksUrl = "/boosters#christmas";
export const christmasBackUrl = "/shop?cosmetic=christmas_star";

export type ChristmasReward =
  | { kind: "regular" | "decision" | "advent" | "karas"; quantity: number; cosmeticId: null }
  | { kind: "cosmetic"; quantity: number; cosmeticId: string };

export type ChristmasPackKind = "christmas" | "advent" | "tree";
export type ChristmasState = {
  active: boolean;
  day: number;
  startsAt: string;
  endsAt: string;
  balance: number;
  packPrice: number;
  goal: number;
  total: number;
  contributed: number;
  treeRewardClaimed: boolean;
  gifts: { day: number; claimed: boolean; reward?: ChristmasReward }[];
  packs: { id: string; kind: ChristmasPackKind }[];
};

export async function christmasAction(action: "buy" | "donate" | "gift" | "tree", value: number, request: string) {
  const { data, error } = await createClient().rpc("christmas_event_action", {
    p_action: action, p_value: value, p_request: request
  });
  if (error) throw new Error(error.message);
  publishPlayerSnapshotInvalidation(["balance", "profile"]);
  return data as ChristmasState;
}

export function useChristmasEvent(enabled = christmasPreview) {
  const [event, updateEvent] = useState<ChristmasState | null>(null);
  const revision = useRef(0);
  const [failed, setFailed] = useState(false);
  const setEvent = useCallback((data: ChristmasState) => {
    revision.current++;
    updateEvent(data);
    setFailed(false);
  }, []);
  const reload = useCallback(async (signal?: AbortSignal) => {
    if (!enabled) return;
    const requestRevision = ++revision.current;
    try {
      const request = createClient().rpc("get_christmas_event");
      const { data, error } = await (signal ? request.abortSignal(signal) : request);
      if (signal?.aborted || requestRevision !== revision.current) return;
      if (error) throw new Error(error.message);
      updateEvent(data as ChristmasState | null);
      setFailed(!data);
    } catch {
      if (!signal?.aborted && requestRevision === revision.current) setFailed(true);
    }
  }, [enabled]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const refresh = () => { void reload(controller.signal); };
    refresh();
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [enabled, reload]);
  return { event, setEvent, failed, reload };
}
