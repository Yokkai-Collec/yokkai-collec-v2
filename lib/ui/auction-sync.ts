import { getAuction, type AuctionDetail } from "@/lib/data/market";
import { watchMysteryDeadline } from "./visible-polling";

// Keep periodic reads and the exact deadline on the same sequence as bids.
// The deadline can supersede a slow read, but must never race a local write.
export function startAuctionReads(
  id: string,
  sequence: { current: number },
  writing: { current: boolean },
  receive: (auction: AuctionDetail) => void,
  revealAt?: string,
  clockOffset = 0
) {
  let active = true;
  let loading = false;
  let finishing = false;
  async function refresh(reveal = false) {
    if (
      !active ||
      writing.current ||
      finishing ||
      (!reveal && loading) ||
      document.hidden
    )
      return false;
    if (reveal) finishing = true;
    else loading = true;
    try {
      const read = ++sequence.current;
      const next = await getAuction(id, reveal);
      if (!active || read !== sequence.current) return false;
      receive(next);
      return next.status !== "active" || next.endsAt !== revealAt;
    } catch (error) {
      if (process.env.NODE_ENV !== "production")
        console.error("[market] automatic refresh failed", error);
      return false;
    } finally {
      if (reveal) finishing = false;
      else loading = false;
    }
  }
  const cancel = watchMysteryDeadline(
    revealAt,
    () => refresh(true),
    clockOffset
  );
  return {
    refresh,
    dispose() {
      active = false;
      cancel();
    }
  };
}
