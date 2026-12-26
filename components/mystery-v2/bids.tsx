import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { AuctionPresentation } from "@/components/community-views";
import { CommerceGate } from "@/components/commerce-access";
import { gameErrorKey } from "@/i18n/game-messages";
import { BidForm } from "./bid-form";

export function Offers({
  auction,
  onBid
}: {
  auction: AuctionPresentation;
  onBid?: (amount: number) => Promise<void>;
}) {
  const t = useTranslations("mysteryV2");
  const all = useTranslations();
  const [typed, setTyped] = useState<string>();
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const [error, setError] = useState("");
  const minimum = auction.nextBid;
  if (auction.bidSyncing)
    return <p role="status">{all("blackMarket.bidSyncing")}</p>;
  if (!onBid || minimum == null) return null;
  async function submit(total: number) {
    if (!onBid || locked.current) return;
    locked.current = true;
    setPending(true);
    setError("");
    try {
      await onBid(total);
      setTyped(undefined);
    } catch (e) {
      const code = e instanceof Error ? e.message : "";
      setError(
        code === "MYSTERY_PARTICIPATION_CLOSED"
          ? t("finale.spectator")
          : code === "MYSTERY_ALREADY_LEADING"
            ? t("ahead")
            : all(gameErrorKey(code))
      );
    } finally {
      locked.current = false;
      setPending(false);
    }
  }
  return (
    <CommerceGate>
      <BidForm
        value={typed ?? String(minimum)}
        minimum={minimum}
        balance={auction.balance ?? 0}
        committed={auction.status === "leading" ? auction.amount : 0}
        pending={pending}
        onChange={value => {
          setTyped(value);
          setError("");
        }}
        onSubmit={submit}
        error={error}
        outbid={auction.status === "outbid"}
      />
    </CommerceGate>
  );
}
