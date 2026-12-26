import { useTranslations } from "next-intl";
import { AuctionPlayerLink } from "@/components/auction-player-link";
import { StyledPlayerAvatar } from "@/components/styled-player-avatar";
import type { MysteryWinner } from "@/lib/data/market";
import { BidderName } from "./bid-motion";
import { Gold } from "./ui";

export function WinningBid({
  winner,
  amount
}: {
  winner?: MysteryWinner | null;
  amount?: number;
}) {
  const t = useTranslations("mysteryV2");
  if (!winner && amount == null) return null;
  return (
    <div className="mv-win-bid">
      {winner && (
        <div className="mv-win-player">
          <AuctionPlayerLink pseudo={winner.name} avatar>
            <StyledPlayerAvatar
              size={24}
              name={winner.name}
              image={winner.avatarUrl ?? undefined}
            />
          </AuctionPlayerLink>
          <b className="min-w-0">
            <BidderName
              label={winner.mine ? t("you") : winner.name}
              bidder={winner}
            />
          </b>
        </div>
      )}
      {amount != null && <Gold amount={amount} />}
    </div>
  );
}
