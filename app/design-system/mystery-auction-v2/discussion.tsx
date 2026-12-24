import { useMemo, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import {
  AuctionChatPanel,
  type AuctionChatAdapter
} from "@/components/auction-chat-panel";
import type { AuctionChatMessage } from "@/lib/data/market";
import { players } from "./simulation";
import { Icon } from "./art";

const participants = players.map(([pseudo, image], i) => ({
  userId: "demo-" + i,
  pseudo,
  avatarUrl: "/assets/" + image,
  mine: false
}));
const viewer = {
  userId: "demo-me",
  pseudo: "Bbdou",
  avatarUrl: "/assets/premium-examples/bbdou-avatar.jpeg",
  mine: true
};

// One in-memory thread per edition. Polls and sends never reach the live auction.
function localChat(lines: string[]): AuctionChatAdapter {
  const messages: AuctionChatMessage[] = [];
  const blocked = new Set<string>();
  const moderation: NonNullable<AuctionChatAdapter["moderation"]> = {
    list: async () =>
      participants
        .filter(p => blocked.has(p.userId))
        .map(p => ({ id: p.userId, pseudo: p.pseudo })),
    block: async id => blocked.add(id),
    unblock: async id => blocked.delete(id),
    report: async input => {
      if (input.blockAlso) blocked.add(input.userId);
    }
  };
  return {
    moderation,
    preview: {
      profile: async id => {
        const player =
          participants.find(p => p.userId === id || p.pseudo === id) ?? viewer;
        return {
          id: player.userId,
          pseudo: player.pseudo,
          avatarUrl: player.avatarUrl,
          bio: "",
          bannerCard: null,
          friendshipStatus: "none",
          isPublic: false,
          canViewCollection: false,
          featuredCards: [],
          friends: [],
          friendsVisible: false,
          cardCount: null,
          distinctCardCount: null
        };
      },
      blocked: moderation.list,
      moderation,
      wishlist: async () => [],
      friendAction: { send: async () => true, respond: async () => true }
    },
    get: async () => {
      if (!messages.length)
        lines.forEach((message, index) =>
          messages.push({
            ...participants[lines.length - 1 - index],
            id: "seed-" + index,
            message,
            createdAt: new Date(
              Date.now() - (lines.length - index) * 60000
            ).toISOString()
          })
        );
      return {
        canPost: true,
        participants: participants.filter(p => !blocked.has(p.userId)),
        messages: messages.filter(m => !blocked.has(m.userId))
      };
    },
    send: async (_id, message, gifUrl) => {
      const sent = {
        ...viewer,
        id: "local-" + messages.length,
        message,
        gifUrl,
        createdAt: new Date().toISOString()
      };
      messages.push(sent);
      return sent;
    }
  };
}

export function AuctionDiscussion({
  joined,
  ended,
  bidCount,
  children
}: {
  joined: boolean;
  ended: boolean;
  bidCount: number;
  children: ReactNode;
}) {
  const t = useTranslations("mysteryV2");
  const [showBids, setShowBids] = useState(false);
  const [chat] = useState(() =>
    localChat([t("chatFirst"), t("chatSecond"), t("chatThird")])
  );
  const adapter = useMemo<AuctionChatAdapter>(
    () => ({
      ...chat,
      get: async id => ({ ...(await chat.get(id)), canPost: joined && !ended })
    }),
    [chat, joined, ended]
  );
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
          auctionId="mystery-v2-demo"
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
