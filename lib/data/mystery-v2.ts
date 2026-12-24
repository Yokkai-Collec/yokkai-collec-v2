import { createClient } from "@/utils/supabase/client";
import { invalidatePlayerSnapshots, type Card } from "./cards";

type MysteryPrize = Card & { shiny: boolean; catalogueImage: string };
type MysteryOptions = [MysteryPrize, MysteryPrize];
type MysteryChoice = 0 | 1;

export type MysteryRound = {
  edition: "classic" | "premium" | "legendary";
  participants: number;
  // Percentages (0 to 100). The legacy mysteryLrChance field uses 0 to 1.
  rates: {
    lr: number;
    ssrIfNotLr: number;
    minimum: "R" | "SR" | "SSR" | "LR";
    shiny: number;
    doubleChoice: boolean;
    special: boolean;
  };
  nextShiny: number;
  category: string | null;
  license: string | null;
  options: MysteryOptions | null;
  deadline: string | null;
  chosen: MysteryChoice | null;
  automatic: boolean | null;
};

export type PendingMysteryChoice = Pick<MysteryRound, "edition" | "participants"> & {
  id: string;
  amount: number;
  options: MysteryOptions;
  deadline: string;
};

export async function getPendingMysteryChoices(): Promise<PendingMysteryChoice[]> {
  const { data, error } = await createClient().rpc("my_pending_mystery_choices");
  if (error) throw error;
  return data;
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
