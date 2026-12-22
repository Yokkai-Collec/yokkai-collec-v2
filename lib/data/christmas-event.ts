import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/utils/supabase/client";
import { publishPlayerSnapshotInvalidation } from "@/lib/data/player-state";
import type { Card } from "@/lib/data/cards";
import {
  christmasContentAvailable,
  christmasEnabled,
  christmasSchedule
} from "@/lib/data/christmas-season";
export const christmasEventUrl = "/events/christmas";
export const christmasTreeUrl = `${christmasEventUrl}?tab=tree`;
export const christmasPacksUrl = "/boosters#christmas";
export const goldPackHash = "gold";
export const goldPackUrl = `/boosters#${goldPackHash}`;
export const treeSsrPackHash = "tree-ssr";
export type TreeSsrCount = 1 | 2;
export const christmasBackUrl = "/shop?cosmetic=christmas_star";
export const christmasTreeGiftUrl = "/shop?gift=christmas-tree";
export const verifyChristmasDiscordUrl = "/?discord-reward=claim";

export function useChristmasContentAvailable() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    if (!christmasEnabled) return;
    let timer: number;
    function check() {
      const now = Date.now();
      const started = christmasContentAvailable(now);
      setAvailable(started);
      const remaining = Date.parse(christmasSchedule.startsAt) - now;
      if (!started && remaining > 0)
        timer = window.setTimeout(check, Math.min(remaining, 86_400_000));
    }
    check();
    return () => window.clearTimeout(timer);
  }, []);
  return available;
}

export function useChristmasRoster(enabled: boolean) {
  const [cards, setCards] = useState<Card[]>([]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    fetch("/api/christmas/roster", { signal: controller.signal })
      .then(async response => {
        if (!response.ok) return;
        const roster: Card[] = await response.json();
        if (!controller.signal.aborted) setCards(roster);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [enabled]);
  return cards;
}

export type ChristmasReward =
  | {
      kind: "regular" | "decision" | "advent" | "christmas" | "karas" | "regular_lr" | "regular_ssr";
      quantity: number;
      cosmeticId: null;
    }
  | { kind: "cosmetic" | "back"; quantity: number; cosmeticId: string };

export type ChristmasPackKind =
  | "christmas"
  | "advent"
  | "tree";
export type ChristmasState = {
  active: boolean;
  day: number;
  startsAt: string;
  endsAt: string;
  balance: number;
  packPrice: number;
  packPurchaseLimit: number;
  freePacksToday: number | null;
  lrRatePerPack: number | null;
  nextResetAt: string | null;
  goal: number;
  total: number;
  contributed: number;
  treeRewardClaimed: boolean;
  treeMilestonesClaimed: number[];
  treeMilestonesToReveal: number[];
  gifts: { day: number; claimed: boolean; reward?: ChristmasReward }[];
  discordVerified?: boolean;
  goldPacks?: number;
  treeSsrPacks?: TreeSsrCount[];
  packs: { id: string; kind: ChristmasPackKind }[];
};

export async function christmasAction(action: "buy" | "donate" | "gift", value: number, request: string) {
  const { data, error } = await createClient().rpc("christmas_event_action", {
    p_action: action, p_value: value, p_request: request
  });
  if (error) throw new Error(error.message);
  publishPlayerSnapshotInvalidation(["balance", "profile"]);
  return data as ChristmasState;
}

export function useChristmasEvent(enabled: boolean, deliverTreeRewards = false) {
  const [event, updateEvent] = useState<ChristmasState | null>(null);
  const revision = useRef(0);
  const acknowledging = useRef(false);
  const [failed, setFailed] = useState(false);
  const setEvent = useCallback((data: ChristmasState) => {
    revision.current++;
    updateEvent(data);
    setFailed(false);
  }, []);
  const reload = useCallback(async (signal?: AbortSignal, seen?: number) => {
    if (!enabled || acknowledging.current) return false;
    if (seen !== undefined) acknowledging.current = true;
    const requestRevision = ++revision.current;
    try {
      const db = createClient();
      const request = deliverTreeRewards
        ? db.rpc("sync_christmas_tree_rewards", { p_seen: seen ?? null })
        : db.rpc("get_christmas_event");
      const { data, error } = await (signal ? request.abortSignal(signal) : request);
      if (error) throw new Error(error.message);
      const synced = deliverTreeRewards
        ? (data as { event: ChristmasState; delivered: boolean } | null)
        : null;
      if (synced?.delivered) publishPlayerSnapshotInvalidation(["profile"]);
      if (signal?.aborted || requestRevision !== revision.current) return !signal?.aborted;
      const next = deliverTreeRewards ? synced?.event ?? null : data as ChristmasState | null;
      updateEvent(next);
      setFailed(!next);
      return !!next;
    } catch {
      if (!signal?.aborted && requestRevision === revision.current) setFailed(true);
      return false;
    } finally {
      if (seen !== undefined) acknowledging.current = false;
    }
  }, [enabled, deliverTreeRewards]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const refresh = () => {
      if (!deliverTreeRewards || !document.hidden) void reload(controller.signal);
    };
    refresh();
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    if (deliverTreeRewards) document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, deliverTreeRewards, reload]);
  const nextBoundary = event?.nextResetAt ?? (event?.active ? event.endsAt : null);
  useEffect(() => {
    if (!enabled || !nextBoundary) return;
    const wait = Date.parse(nextBoundary) - Date.now();
    if (wait <= 0) return;
    const timer = window.setTimeout(() => void reload(), wait + 100);
    return () => window.clearTimeout(timer);
  }, [enabled, nextBoundary, reload]);
  return { event, setEvent, failed, reload };
}
