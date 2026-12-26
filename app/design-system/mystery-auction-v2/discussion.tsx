import { useMemo } from "react";
import { useTranslations } from "next-intl";
import type { AuctionChatAdapter } from "@/components/auction-chat-panel";
import type { AuctionChatMessage } from "@/lib/data/market";
import { choiceThreshold, demoBidder, me, players } from "./simulation";
import { demoWinnings } from "./history";

function chatPlayer(index: number) {
  const { name, avatarUrl, proMonths, proStreak } = demoBidder(index);
  return {
    userId: index === me ? "demo-me" : "demo-" + index,
    pseudo: name,
    avatarUrl,
    mine: index === me,
    profileStyle:
      proMonths == null
        ? undefined
        : { active: true, style: {}, proMonths, proStreak }
  };
}
const participants = players.map((_, i) => chatPlayer(i));
const viewer = chatPlayer(me);
const profiles = [...participants, viewer].map((player, index) => ({
  ...player,
  cards: player.mine || player.pseudo === "Nox" ? [] : demoWinnings(index)
}));
function demoProfile(id = viewer.userId) {
  const player = profiles.find(p => p.userId === id || p.pseudo === id);
  if (!player) throw new Error("Unknown demo player");
  return player;
}

// One in-memory thread per edition. Polls and sends never reach the live auction.
function localChat(lines: string[], round: number): AuctionChatAdapter {
  const messages: AuctionChatMessage[] = [];
  const blocked = new Set<string>();
  const wishlist = new Set<string>();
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
        const player = demoProfile(id);
        const count = player.cards.length;
        return {
          id: player.userId,
          pseudo: player.pseudo,
          avatarUrl: player.avatarUrl,
          profileStyle: player.profileStyle,
          bio: "",
          bannerCard: player.cards[0] ?? null,
          friendshipStatus: "none",
          isPublic: count > 0,
          canViewCollection: count > 0,
          featuredCards: player.cards,
          friends: [],
          friendsVisible: false,
          cardCount: count || null,
          distinctCardCount: count || null
        };
      },
      friendCollection: async id => demoProfile(id).cards,
      friendAlbums: async () => ({ items: [], total: 0 }),
      featuredItems: async () => ({ items: [], binderKeys: [], folderIds: [] }),
      discovery: {
        get: async id => {
          const card = profiles.flatMap(p => p.cards).find(c => c.id === id);
          if (!card) throw new Error("Unknown demo card");
          return {
            card,
            marketValue: null,
            activeAuctionId: null,
            wishlisted: wishlist.has(id),
            ownerCount: 1,
            owners: [{ private: true }]
          };
        },
        toggle: async id => {
          if (!wishlist.delete(id)) wishlist.add(id);
          return wishlist.has(id);
        }
      },
      blocked: moderation.list,
      moderation,
      wishlist: async () => [],
      friendAction: {
        send: async () => true,
        respond: async () => true,
        unblock: moderation.unblock
      }
    },
    get: async () => {
      if (!messages.length)
        lines.forEach((message, index) =>
          messages.push({
            ...participants[lines.length - 1 - index],
            id: `seed-${round}-${index}`,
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

export function useDemoChat(round: number, canPost: boolean) {
  const t = useTranslations("mysteryV2");
  const chat = useMemo(
    () =>
      localChat(
        [
          t("chatOpening"),
          t("chatReply", { count: choiceThreshold }),
          t("chatFirst"),
          t("chatSecond"),
          t("chatThird")
        ],
        round
      ),
    [round, t]
  );
  return useMemo<AuctionChatAdapter>(
    () => ({
      ...chat,
      get: async id => ({ ...(await chat.get(id)), canPost })
    }),
    [chat, canPost]
  );
}
