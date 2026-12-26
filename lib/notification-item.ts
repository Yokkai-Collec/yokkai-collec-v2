import { completionTitle } from "@/lib/ui/completion-title";
import type { useTranslations } from "next-intl";
import type { AppNotification } from "@/lib/data/notifications";
import { ranks } from "@/lib/ui/pro-loyalty";

export const notificationStyle = {
  "pro-badge": ["✦", "text-accent-gold"],
  "player-title": [
    "",
    "bg-violet-500/20 text-violet-200 ring-1 ring-inset ring-violet-400/25"
  ],
  "request-refund": ["↩", "text-accent-gold bg-accent-gold/14"],
  "request-offer": ["", "yk-offer-icon"],
  wishlist: ["♥", "text-rarity-ssr bg-rarity-ssr/14"],
  outbid: ["↑", "text-danger bg-danger/14"],
  trade: ["⇄", "text-accent-neon bg-accent-neon/14"],
  "trade-counter": ["↺", "text-accent-neon bg-accent-neon/14"],
  "trade-accepted": ["✓", "text-success bg-success/14"],
  "trade-declined": ["×", "text-danger bg-danger/14"],
  "trade-cancelled": ["−", "text-ink-2 bg-veil"],
  "mystery-auction": [
    "",
    "bg-sky-500/10",
    "/assets/events/mystery-notification.svg"
  ],
  won: ["✓", "text-success bg-success/14"],
  sold: ["◆", "text-accent-gold bg-accent-gold/14"],
  mention: ["@", "text-accent-neon bg-accent-neon/14"],
  message: ["✉", "text-accent-neon bg-accent-neon/14"],
  reply: ["↩", "text-accent-neon bg-accent-neon/14"],
  friend: ["+", "text-accent-neon bg-accent-neon/14"],
  mission: ["✦", "text-success bg-success/14"]
};
export type NotificationItem = {
  id: string;
  title: string;
  text: string;
  time: string;
  read: boolean;
  progressCompletion?: boolean;
  profileOnly?: boolean;
  proBadgeSrc?: string;
  requestCards?: AppNotification["requestCards"];
  requestCount?: number;
  refundCards?: AppNotification["refundCards"];
  href?: string;
  kind: keyof typeof notificationStyle;
};
function socialReplyHref(notification: AppNotification) {
  // A new reply can reuse the same grouped notification id.
  return `/social/replies/${encodeURIComponent(notification.id)}?at=${encodeURIComponent(notification.createdAt)}`;
}
export function notificationItem(
  notification: AppNotification,
  t: ReturnType<typeof useTranslations<"topbar">>,
  time?: string,
  achievementT?: ReturnType<typeof useTranslations<"achievementUi">>,
  missionT?: ReturnType<typeof useTranslations<"missionUi">>,
  catalogueT?: ReturnType<typeof useTranslations<"achievementCatalog">>,
  titles?: ReturnType<typeof useTranslations<"playerTitles.names">>,
  badgeNames?: ReturnType<typeof useTranslations<"loyalty.names">>
): NotificationItem {
  const common = {
    id: notification.id,
    time: time ?? new Date(notification.createdAt).toLocaleString("en-US"),
    read: !!notification.readAt
  };
  if (notification.type === "pro_badge_unlocked") {
    const rank = ranks.find(r => r.month === notification.proBadgeMonth);
    const name = rank && badgeNames?.(`tier${rank.month}`);
    return {
      ...common,
      title: t("notificationProBadgeTitle"),
      text:
        !rank || !name
          ? t("notificationProBadgeFallback")
          : rank.month === 0
            ? t("notificationProBadgeFirst", { name })
            : t("notificationProBadgeText", { name, months: rank.month }),
      proBadgeSrc:
        rank && rank.month >= 6
          ? rank.src.replace("/loyalty/", "/loyalty/still/")
          : rank?.src,
      href: "/settings#subscription",
      kind: "pro-badge"
    };
  }
  if (notification.type === "player_title_unlocked") {
    const id = notification.titleId;
    return {
      ...common,
      title: t("notificationNewTitle"),
      text: notification.titleLicense
        ? t("notificationNewTitleText", {
            title: completionTitle(id ?? "", notification.titleLicense, titles)
          })
        : id && titles?.has(id)
          ? t("notificationNewTitleText", { title: titles(id) })
          : t("notificationNewTitleFallback"),
      href: "/profile",
      kind: "player-title"
    };
  }
  if (
    notification.type === "market_request_obtained" ||
    notification.type === "market_request_locked" ||
    notification.type === "market_request_unavailable"
  ) {
    const count = notification.refundCards?.length ?? 1;
    return {
      ...common,
      refundCards: notification.refundCards,
      title: t(
        count > 1 ? "notificationRefundsTitle" : "notificationRefundTitle"
      ),
      text:
        count > 1
          ? t(
              notification.type === "market_request_obtained"
                ? "notificationAcquiredSummary"
                : "notificationRefundSummary",
              {
                count,
                karaAmount: notification.karaAmount ?? 0
              }
            )
          : t(
              notification.type === "market_request_obtained"
                ? "notificationAcquired"
                : notification.type === "market_request_locked"
                  ? "notificationRequestLocked"
                  : "notificationRequestUnavailable",
              {
                cardName:
                  notification.cardName ?? t("notificationCardFallback"),
                karaAmount: notification.karaAmount ?? 0
              }
            ),
      href: "/market/requests?view=mine",
      kind: "request-refund"
    };
  }
  if (notification.type === "market_request_outbid")
    return {
      ...common,
      title: t("notificationHigherRequest"),
      text: t("notificationHigherRequestText"),
      href: "/market/requests?view=mine&status=open",
      kind: "request-offer"
    };
  if (notification.type === "market_request_open") {
    const count = notification.requestCount ?? 1;
    if (!count)
      return {
        ...common,
        title: t("notificationRequestsClosed"),
        text: t("notificationRequestsClosedText"),
        href: "/market/requests",
        kind: "request-offer"
      };
    const karaAmount = notification.karaAmount ?? 0;
    return {
      ...common,
      title: t(
        count > 1 ? "notificationRequestsTitle" : "notificationRequestTitle"
      ),
      text:
        count > 1
          ? t("notificationRequestsText", { count, karaAmount })
          : t("notificationRequestText", {
              cardName: notification.cardName ?? t("notificationCardFallback"),
              karaAmount
            }),
      href: `/market/requests?notice=${encodeURIComponent(notification.id)}`,
      kind: "request-offer",
      requestCards: notification.requestCards,
      requestCount: count
    };
  }
  if (notification.type === "referral_event_tier")
    return {
      ...common,
      title: t("notificationReferralEventTitle"),
      text: notification.referralPackCards
        ? t("notificationReferralEventPack", {
            count: notification.referralPackCards
          })
        : t("notificationReferralEventText", {
            amount: notification.referralReward ?? 0
          }),
      href: "/referral-event",
      kind: "mission"
    };
  if (
    notification.type === "wall_post_mention" ||
    notification.type === "wall_reply_mention"
  ) {
    const isReply = notification.type === "wall_reply_mention";

    return {
      ...common,
      title: t("notificationWallMentionTitle"),
      text: t(
        isReply
          ? "notificationWallReplyMentionText"
          : "notificationWallPostMentionText",
        {
          actorPseudo:
            notification.actorPseudo ?? t("notificationFriendFallback")
        }
      ),
      href: socialReplyHref(notification),
      kind: "mention"
    };
  }
  if (notification.type === "wall_reply_received")
    return {
      ...common,
      title: t("notificationCommentReplyTitle"),
      text: t("notificationCommentReplyText", {
        actorPseudo: notification.actorPseudo ?? t("notificationFriendFallback")
      }),
      href: socialReplyHref(notification),
      kind: "reply"
    };
  if (notification.type === "wall_post_reply")
    return {
      ...common,
      title: t("notificationReplyTitle"),
      text: t("notificationReplyText", {
        actorPseudo: notification.actorPseudo ?? t("notificationFriendFallback")
      }),
      href: socialReplyHref(notification),
      kind: "reply"
    };
  if (notification.type === "private_message_received")
    return {
      ...common,
      title: t("notificationMessageTitle"),
      text: t("notificationMessageText", {
        actorPseudo: notification.actorPseudo ?? t("notificationFriendFallback")
      }),
      href: `/friends?message=${encodeURIComponent(notification.referenceId)}`,
      kind: "message"
    };
  if (notification.type === "friend_request_accepted")
    return {
      ...common,
      title: t("notificationFriendAcceptedTitle"),
      text: t("notificationFriendAcceptedText", {
        actorPseudo: notification.actorPseudo ?? t("notificationDeletedPlayer")
      }),
      href: notification.actorPseudo
        ? `/profile/${encodeURIComponent(notification.referenceId)}`
        : "/friends",
      kind: "friend"
    };
  if (notification.type === "friend_request")
    return {
      ...common,
      title: t("notificationFriendTitle"),
      text: t("notificationFriendText", {
        actorPseudo: notification.actorPseudo ?? t("notificationDeletedPlayer")
      }),
      href: "/friends",
      kind: "friend"
    };
  if (
    notification.type === "mystery_auction_started" ||
    notification.type === "mystery_auction_result"
  ) {
    const { mysteryResult, cardName } = notification;
    let text: string;
    if (notification.type === "mystery_auction_started")
      text = t("notificationMysteryStarted");
    else if (mysteryResult === "choice") text = t("notificationMysteryChoice");
    else if (mysteryResult === "reminder")
      text = t("notificationMysteryReminder");
    else if (!cardName) text = t("notificationMysteryPending");
    else if (mysteryResult === "automatic")
      text = t("notificationMysteryAutomatic", { cardName });
    else if (mysteryResult === "won")
      text = t("notificationMysteryWon", { cardName });
    else text = t("notificationMysteryResult", { cardName });
    return {
      ...common,
      title: t("notificationMysteryTitle"),
      text,
      href: `/market/${notification.referenceId}`,
      kind: "mystery-auction"
    };
  }
  if (notification.type === "outbid")
    return {
      ...common,
      title: t("notificationOutbidTitle"),
      text: t("notificationOutbidText", {
        cardName: notification.cardName ?? t("notificationCardFallback")
      }),
      href: `/market/${notification.referenceId}`,
      kind: "outbid"
    };
  if (notification.type === "trade_offer_received")
    return {
      ...common,
      title: t("notificationOfferTitle"),
      text: t("notificationOfferText", {
        actorPseudo: notification.actorPseudo ?? t("notificationDeletedPlayer")
      }),
      href: `/trades?offre=${notification.referenceId}`,
      kind: "trade"
    };
  if (notification.type === "trade_counter_offer_received")
    return {
      ...common,
      title: t("notificationCounterTitle"),
      text: t("notificationCounterText", {
        actorPseudo: notification.actorPseudo ?? t("notificationDeletedPlayer")
      }),
      href: `/trades?offre=${notification.referenceId}`,
      kind: "trade-counter"
    };
  if (notification.type === "trade_offer_accepted")
    return {
      ...common,
      title: t("notificationAcceptedTitle"),
      text: t("notificationAcceptedText", {
        actorPseudo: notification.actorPseudo ?? t("notificationDeletedPlayer")
      }),
      href: `/trades?offre=${notification.referenceId}`,
      kind: "trade-accepted"
    };
  if (notification.type === "trade_offer_declined")
    return {
      ...common,
      title: t("notificationDeclinedTitle"),
      text: t("notificationDeclinedText", {
        actorPseudo: notification.actorPseudo ?? t("notificationDeletedPlayer")
      }),
      href: `/trades?offre=${notification.referenceId}`,
      kind: "trade-declined"
    };
  if (notification.type === "trade_offer_cancelled")
    return {
      ...common,
      title: t("notificationCancelledTitle"),
      text: t("notificationCancelledText", {
        actorPseudo: notification.actorPseudo ?? t("notificationDeletedPlayer")
      }),
      href: `/trades?offre=${notification.referenceId}`,
      kind: "trade-cancelled"
    };
  if (notification.type === "auction_won" && notification.purchaseCount === 1)
    return {
      ...common,
      title: t("notificationPurchaseTitle"),
      requestCards: notification.requestCards,
      text: t("notificationPurchaseText", {
        cardName: notification.cardName ?? t("notificationCardFallback"),
        karaAmount: notification.karaAmount ?? 0
      }),
      kind: "won",
      href: `/market/${notification.referenceId}`
    };
  if (notification.type === "auction_won" && notification.purchaseCount)
    return {
      ...common,
      title: t("notificationPurchases"),
      requestCards: notification.requestCards,
      requestCount: notification.purchaseCount,
      text: t("notificationPurchasesText", {
        count: notification.purchaseCount,
        karaAmount: notification.karaAmount ?? 0
      }),
      kind: "won",
      href: "/market/requests?view=mine&status=filled"
    };
  if (notification.type === "auction_won")
    return {
      ...common,
      title: t("notificationWonTitle"),
      text: t("notificationWonText", {
        cardName: notification.cardName ?? t("notificationCardFallback")
      }),
      href:
        !notification.auctionUnavailable && notification.referenceId
          ? `/market/${notification.referenceId}`
          : undefined,
      kind: "won"
    };
  if (notification.type === "auction_sold")
    return {
      ...common,
      title: t("notificationSoldTitle"),
      text: t("notificationSoldText", {
        cardName:
          notification.cardName ??
          t(
            notification.auctionUnavailable
              ? "notificationCardFallback"
              : "notificationCharacterFallback"
          ),
        karaAmount: notification.karaAmount ?? 0
      }),
      href:
        !notification.auctionUnavailable && notification.referenceId
          ? `/market/${notification.referenceId}`
          : undefined,
      kind: "sold"
    };
  if (notification.type === "auction_chat_mention")
    return {
      ...common,
      title: t("notificationMentionTitle"),
      text: t("notificationMentionText", {
        actorPseudo: notification.actorPseudo ?? t("notificationDeletedPlayer"),
        cardName: notification.cardName ?? t("notificationAuctionFallback")
      }),
      href: `/market/${notification.referenceId}#chat-enchere`,
      kind: "mention"
    };
  if (notification.type === "mission_completed") {
    const objectiveKey = `objectives.${notification.missionMetric}`;
    if (
      notification.missionReward != null &&
      notification.missionPoints != null
    )
      return {
        ...common,
        profileOnly: true,
        progressCompletion: true,
        title: t(
          notification.missionPeriod === "weekly"
            ? "notificationWeeklyMissionRewardTitle"
            : "notificationDailyMissionRewardTitle"
        ),
        text: t("notificationMissionRewardText", {
          karaAmount: notification.missionReward,
          points: notification.missionPoints
        }),
        href: "/achievements#missions",
        kind: "mission"
      };
    return {
      ...common,
      profileOnly: true,
      title: t(
        notification.missionPeriod === "weekly"
          ? "notificationWeeklyMissionTitle"
          : "notificationDailyMissionTitle"
      ),
      text:
        missionT?.has(objectiveKey) && notification.missionTarget != null
          ? missionT(objectiveKey, { count: notification.missionTarget })
          : t("notificationMissionFallback"),
      href: "/achievements#missions",
      kind: "mission"
    };
  }
  if (
    notification.type === "achievement_completed" ||
    notification.type === "catalogue_achievement_completed"
  ) {
    const achievementKey = `title${(notification.referenceId ?? "").replace(/-([a-z])/g, (_, c) => c.toUpperCase())}`;
    const familyKey = `${notification.achievementFamily}.title`;
    const familyDescription = `${notification.achievementFamily}.description`;
    const achievementName = catalogueT?.has(familyKey)
      ? catalogueT(familyKey)
      : achievementT?.has(achievementKey)
        ? achievementT(achievementKey)
        : (notification.achievementName ??
          t("notificationAchievementFallback"));
    return {
      ...common,
      ...(notification.type === "catalogue_achievement_completed"
        ? { progressCompletion: true }
        : {}),
      title: t("notificationAchievementTitle"),
      text:
        catalogueT?.has(familyDescription) &&
        notification.achievementTarget != null &&
        notification.achievementTarget !== 999
          ? t("notificationCatalogueAchievementText", {
              achievementName,
              objective: catalogueT(familyDescription, {
                target: notification.achievementTarget
              }),
              category: notification.achievementCategory ?? "none"
            })
          : t("notificationAchievementText", { achievementName }),
      href: `/achievements#${notification.referenceId}`,
      kind: "mission"
    };
  }
  if (notification.type === "black_market_ending")
    return {
      ...common,
      title: t("notificationBlackMarketEndingTitle"),
      text: t("notificationBlackMarketEndingText", {
        cardName: notification.cardName ?? t("notificationWishlistCardFallback")
      }),
      href: `/market/${notification.referenceId}`,
      kind: "wishlist"
    };
  if (notification.type === "black_market_card_open")
    return {
      ...common,
      title: t("notificationBlackMarketTitle"),
      text: t("notificationBlackMarketText", {
        cardName: notification.cardName ?? t("notificationWishlistCardFallback")
      }),
      href: `/market/${notification.referenceId}`,
      kind: "wishlist"
    };
  if (notification.type === "wishlist_card_on_auction")
    return {
      ...common,
      title: t("notificationWishlistTitle"),
      text: t("notificationWishlistText", {
        cardName: notification.cardName ?? t("notificationWishlistCardFallback")
      }),
      href: `/market/${notification.referenceId}`,
      kind: "wishlist"
    };
  return {
    ...common,
    title: t("notificationActivityTitle"),
    text: t("notificationActivityText"),
    kind: "mission"
  };
}
