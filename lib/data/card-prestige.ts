"use client";

import { createClient } from "@/utils/supabase/client";
import { subscribePlayerSnapshotInvalidation } from "@/lib/data/player-state";

type MasterFrame = import("@/lib/ui/binder-prestige").MasterFrame;
type Stage = import("@/lib/ui/binder-prestige").PrestigeStage;
type Listener = (active: boolean, frame?: MasterFrame, stage?: Stage) => void;
type Entry = { listeners: Set<Listener>; active: boolean; frame?: MasterFrame; stage?: Stage };
const mounted = new Map<string, Entry>();
const pending = new Set<string>();
let scheduled = false;
let generation = 0;
let player: string | undefined;

function schedule() {
  if (scheduled || !pending.size) return;
  scheduled = true;
  setTimeout(flush, 0);
}

async function flush() {
  scheduled = false;
  // Cards can mount before Supabase restores the session, or outlive sign-out.
  if (!player) return;
  const version = generation;
  const entries = [...pending].map(key => [key, mounted.get(key)] as const);
  pending.clear();
  for (let start = 0; start < entries.length; start += 500) {
    const batch = entries.slice(start,start+500);
    const ids = (prefix: string) => batch.filter(([key]) => key.startsWith(prefix)).map(([key])=>key.slice(2));
    try {
      const {data,error} = await createClient().rpc("get_visible_card_prestige", {
        p_instances: ids("i:"), p_catalogue: ids("c:")
      });
      if (version !== generation) return;
      if (error || !Array.isArray(data)) continue;
      const active = new Set(data);
      const metadata = new Map<string, Pick<Entry, "frame" | "stage">>();
      for (const item of data) {
        if (typeof item?.token !== "string") continue;
        metadata.set(item.token, {
          frame: item.frame === "solstice" ? item.frame : undefined,
          stage: item.stage === 2 || item.stage === 3 ? item.stage : undefined
        });
      }
      for (const [key, entry] of batch) {
        if (!entry || mounted.get(key) !== entry || !active.has(key)) continue;
        entry.active = true;
        const info = metadata.get(key);
        entry.frame = info?.frame;
        entry.stage = info?.stage;
        entry.listeners.forEach(listener => listener(true, entry.frame, entry.stage));
      }
    } catch {
      // A missing cosmetic must never prevent the card from rendering.
    }
  }
}

function refresh() {
  generation++;
  for (const [key,entry] of mounted) {
    if (entry.active) entry.listeners.forEach(listener => listener(false));
    entry.active = false;
    entry.frame = undefined;
    entry.stage = undefined;
    pending.add(key);
  }
  schedule();
}

subscribePlayerSnapshotInvalidation((scopes,reason) => {
  if (reason !== "lock" && scopes.includes("collection")) refresh();
});

createClient().auth.onAuthStateChange((event,session) => {
  const nextPlayer = event === "SIGNED_OUT" ? undefined : session?.user.id;
  if (player !== nextPlayer) {
    player = nextPlayer;
    refresh();
  }
});

// Keep a card only while displayed. Reopening it after a trade must recheck its owner.
export function subscribeCardPrestige(key: string, listener: Listener) {
  let entry = mounted.get(key);
  if (!entry) {
    entry = {active:false,listeners:new Set()};
    mounted.set(key,entry);
    pending.add(key);
    schedule();
  }
  entry.listeners.add(listener);
  listener(entry.active, entry.frame, entry.stage);
  return () => {
    entry.listeners.delete(listener);
    if (!entry.listeners.size) {
      mounted.delete(key);
      pending.delete(key);
    }
  };
}
