import type { MysteryRates, SecondWindFrom } from "@/lib/ui/mystery-v2-rules";
import { createClient } from "@/utils/supabase/client";
import { invalidatePlayerSnapshots, type Card } from "./cards";
import { mysteryClockOffset } from "./market";

type MysteryPrize = Card & { shiny: boolean; catalogueImage: string };
type MysteryOptions = [MysteryPrize, MysteryPrize];
type MysteryChoice = 0 | 1;

export type MysteryRound = {
  // Fixed 21:00 Paris deadline. auction.endsAt may move on a late bid.
  scheduledEndsAt: string;
  clockOffset?: number;
  shinyMisses?: number;
  nextShinyMisses?: number;
  edition: "classic" | "premium" | "legendary";
  participants: number;
  // Percentages (0 to 100). The legacy mysteryLrChance field uses 0 to 1.
  rates: MysteryRates;
  secondWindFrom: SecondWindFrom;
  nextShiny: number;
  category: string | null;
  license: string | null;
  options: MysteryOptions | null;
  deadline: string | null;
  chosen: MysteryChoice | null;
  automatic: boolean | null;
};

export type PendingMysteryChoice = Pick<MysteryRound, "edition" | "participants"> & {
  clockOffset?: number;
  id: string;
  amount: number;
  options: MysteryOptions;
  deadline: string;
};

export async function getPendingMysteryChoices(): Promise<PendingMysteryChoice[]> {
  const sentAt = Date.now();
  const { data, error } = await createClient().rpc("my_pending_mystery_choices");
  if (error) throw error;
  return data.map(({ serverNow, ...item }: PendingMysteryChoice & { serverNow?: string }) => ({
    ...item, clockOffset: mysteryClockOffset(serverNow, sentAt)
  }));
}

// The server may already have decided after expiry or in another tab.
// Always return the authoritative index, even when it differs from the request.
export async function chooseMysteryCard(auctionId: string, choice: MysteryChoice): Promise<MysteryChoice> {
  const { data, error } = await createClient().rpc("choose_mystery_card", {
    p_auction_id: auctionId, p_choice: choice
  });
  if (error) throw error;
  invalidatePlayerSnapshots(["collection"]);
  return data;
}
