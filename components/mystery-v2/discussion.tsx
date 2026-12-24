import { useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  AuctionChatPanel,
  type AuctionChatAdapter
} from "@/components/auction-chat-panel";
import { Icon } from "./art";
export function Discussion({
  auctionId,
  adapter,
  bidCount,
  ended,
  children
}: {
  auctionId: string;
  adapter?: AuctionChatAdapter;
  bidCount: number;
  ended: boolean;
  children: ReactNode;
}) {
  const t = useTranslations("mysteryV2");
  const [showBids, setShowBids] = useState(false);
  return (
    <div className="mv-discussion">
      <div className="mv-switch">
        <button
          aria-pressed={!showBids}
          aria-controls="chat-enchere"
          onClick={() => setShowBids(false)}
        >
          <Icon name="chat" size={17} />
          {t("chat")}
        </button>
        <button
          aria-pressed={showBids}
          aria-controls="mv-bids"
          onClick={() => setShowBids(true)}
        >
          {t("offers")}
          <span>{bidCount}</span>
        </button>
      </div>
      <div hidden={showBids}>
        <AuctionChatPanel
          auctionId={auctionId}
          adapter={adapter}
          refreshKey={bidCount}
          finished={ended}
        />
      </div>
      <div id="mv-bids" hidden={!showBids}>
        {children}
      </div>
    </div>
  );
}
