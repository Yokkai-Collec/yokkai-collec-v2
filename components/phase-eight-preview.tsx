"use client";
import { useFormatter, useTranslations } from "next-intl";

import { useEffect, useRef, useState } from "react";
import {
  AchievementHeader,
  AchievementCard,
  AchievementsGallery
} from "@/components/achievements";
import { WishlistView } from "@/components/community-views";
import { MissionGauges } from "@/components/missions";
import { BoostersPreview } from "@/components/boosters-preview";
import type { Missions } from "@/lib/data/missions";
import { notificationItem, Topbar } from "@/components/topbar";
import type { Achievement } from "@/lib/data/achievements";
import type { WishlistCard } from "@/lib/data/wishlist";
import type { AppNotification } from "@/lib/data/notifications";

const now = new Date().toISOString();
const wishlistCards: WishlistCard[] = ["LR", "SSR", "SR", "R", "C"].map(
  (rarity, index) => ({
    id: `wish-${index}`,
    name: [
      "Kuro Kitsune",
      "Aoi Dragon",
      "Ken Flame",
      "Yuki Frost",
      "Ren Cyber"
    ][index],
    category: "Anime",
    anime: [
      "Spirit Realm",
      "Neo Tokyo",
      "Kendo Academy",
      "Winter Saga",
      "Neo Tokyo"
    ][index],
    rarity: rarity as WishlistCard["rarity"],
    image: "/assets/booster-pack.png",
    createdAt: now
  })
);
const rawNotifications: AppNotification[] = [
  {
    id: "n1",
    type: "wishlist_card_on_auction",
    referenceId: "auction-wishlist",
    readAt: null,
    createdAt: now,
    cardName: "Kuro Kitsune",
    actorPseudo: null,
    achievementName: null
  },
  {
    id: "n2",
    type: "outbid",
    referenceId: "auction-outbid",
    readAt: null,
    createdAt: now,
    cardName: "Aoi Dragon",
    actorPseudo: null,
    achievementName: null
  },
  {
    id: "n3",
    type: "auction_won",
    referenceId: "auction-won",
    readAt: null,
    createdAt: now,
    cardName: "Ren Cyber",
    actorPseudo: null,
    achievementName: null
  },
  {
    id: "n4",
    type: "friend_request",
    referenceId: "friend-request",
    readAt: now,
    createdAt: now,
    cardName: null,
    actorPseudo: "CyberSamurai",
    achievementName: null
  },
  {
    id: "n5",
    type: "trade_offer_received",
    referenceId: "trade-offer",
    readAt: now,
    createdAt: now,
    cardName: null,
    actorPseudo: "KpopFan99",
    achievementName: null
  },
  {
    id: "n6",
    type: "achievement_completed",
    referenceId: "market",
    readAt: now,
    createdAt: now,
    cardName: null,
    actorPseudo: null,
    achievementName: "Premier pas dans le marché"
  }
];
const progressNotifications: AppNotification[] = [
  {
    id: "mission",
    type: "mission_completed",
    referenceId: "daily-packs-5",
    readAt: null,
    createdAt: now,
    cardName: null,
    actorPseudo: null,
    achievementName: null,
    missionMetric: "regular_packs_opened",
    missionTarget: 5,
    missionPeriod: "daily"
  },
  {
    id: "achievement",
    type: "catalogue_achievement_completed",
    referenceId: "collector-50",
    readAt: null,
    createdAt: now,
    cardName: null,
    actorPseudo: null,
    achievementName: "Collector",
    achievementFamily: "collector",
    achievementTarget: 50
  }
];

export function AchievementsPreview({
  initialMissions,
  achievements
}: {
  initialMissions: Missions;
  achievements: Achievement[];
}) {
  const [missions, setMissions] = useState(initialMissions);
  const [balance, setBalance] = useState(30040);
  const [items, setItems] = useState(achievements);
  return (
    <>
      <Topbar
        preview
        view="achievements"
        name="Kitsune"
        karas={balance}
        notifications={[]}
      />
      <main className="yk-goals-page">
        <AchievementHeader items={items} />
        <MissionGauges
          data={missions}
          onClaim={(g, p) => {
            const tier = g.milestones.find(m => m.points === p);
            if (!tier || tier.claimedAt || p > g.points) return;
            setBalance(value => value + tier.reward);
            setMissions({
              ...missions,
              periods: missions.periods.map(period =>
                period !== g
                  ? period
                  : {
                      ...g,
                      milestones: g.milestones.map(m =>
                        m === tier ? { ...m, claimedAt: now } : m
                      )
                    }
              )
            });
          }}
          onRefresh={() => {}}
        />
        <AchievementsGallery
          items={items}
          onClaim={async item => {
            setBalance(value => value + item.karasReward);
            setItems(current =>
              current.map(entry =>
                entry.id === item.id ? { ...entry, claimedAt: now } : entry
              )
            );
          }}
        />
      </main>
    </>
  );
}
export function WishlistPreview({ empty = false }: { empty?: boolean }) {
  return (
    <WishlistView
      previewCards={empty ? [] : wishlistCards}
      onRemove={async () => {}}
    />
  );
}
export function NotificationsPreview({
  mode = "list"
}: {
  mode?: "list" | "empty" | "error" | "progress";
}) {
  const tNotifications = useTranslations("topbar");
  const tMissions = useTranslations("missionUi");
  const tCatalogue = useTranslations("achievementCatalog");
  const tPacks = useTranslations("gameUi");
  const format = useFormatter();
  const [read, setRead] = useState(false);
  const notifications = (
    mode === "progress" ? progressNotifications : rawNotifications
  ).map(item =>
    notificationItem(
      read ? { ...item, readAt: now } : item,
      tNotifications,
      mode === "progress"
        ? format.dateTime(new Date(item.createdAt), {
            dateStyle: "short",
            timeStyle: "short",
            timeZone: "Europe/Paris"
          })
        : undefined,
      undefined,
      tMissions,
      tCatalogue
    )
  );
  useEffect(() => {
    if (mode === "progress") return;
    const frame = window.requestAnimationFrame(() =>
      document
        .querySelector<HTMLButtonElement>(
          'button[aria-controls="notifications-panel"]'
        )
        ?.click()
    );
    return () => window.cancelAnimationFrame(frame);
  }, [mode]);
  return (
    <div
      className={mode === "progress" ? "yk-boosters-page w-full" : undefined}
    >
      <Topbar
        view={mode === "progress" ? "packs" : "wishlist"}
        name="Kitsune"
        karas={4920}
        account={mode === "progress" ? <></> : undefined}
        notifications={mode === "empty" ? [] : notifications}
        notificationError={
          mode === "error"
            ? "Impossible de charger tes notifications"
            : undefined
        }
        onRetryNotifications={() => {}}
        onReadAll={() => setRead(true)}
        onOpenNotification={async () => {}}
      />
      {mode === "progress" ? (
        <main
          id="main-content"
          className="yk-game-main mx-auto w-full max-w-6xl px-6 py-10"
        >
          <header className="yk-pack-page-heading">
            <h1 className="yk-title mt-3">{tPacks("yourNextGreatPull")}</h1>
            <p className="mt-4 max-w-xl text-sm leading-6 text-ink-2">
              {tPacks("newYokkaiNewStoriesAlwaysSomethingToDiscover")}
            </p>
          </header>
          <BoostersPreview />
        </main>
      ) : (
        <div className="min-h-96" />
      )}
    </div>
  );
}

export function PhaseEightActionProof({
  marketAchievement
}: {
  marketAchievement: Achievement;
}) {
  const tNotifications = useTranslations("topbar");
  const notifications = rawNotifications.map(item =>
    notificationItem(item, tNotifications)
  );
  const [events, setEvents] = useState<string[]>([]);
  const started = useRef(false);
  const [claimItem, setClaimItem] = useState(marketAchievement);
  const record = (event: string) =>
    setEvents(current =>
      current.includes(event) ? current : [...current, event]
    );
  const expected = [
    "claimAchievement:market",
    "toggleWishlist:wish-0",
    ...notifications.map(item => `notification:${item.id}:${item.href}`)
  ];
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const run = async () => {
      await new Promise(resolve => window.setTimeout(resolve, 100));
      document
        .querySelector<HTMLButtonElement>("[data-proof-claim] button")
        ?.click();
      document
        .querySelector<HTMLButtonElement>(
          "[data-proof-wishlist] .yk-wishlist-item button"
        )
        ?.click();
      document
        .querySelector<HTMLButtonElement>(
          'button[aria-controls="notifications-panel"]'
        )
        ?.click();
      await new Promise(resolve => window.setTimeout(resolve, 100));
      document
        .querySelectorAll<HTMLAnchorElement>(
          "#notifications-panel .yk-notification-list a"
        )
        .forEach(link => link.click());
    };
    void run();
  }, []);
  const passed = expected.every(event => events.includes(event));
  return (
    <div className="yk-social-stack">
      <div
        className={`yk-feedback ${passed ? "yk-feedback-success" : ""}`}
        data-proof-result={passed ? "passed" : "running"}
      >
        <strong>
          {passed ? "Preuve d’intégration réussie" : "Test des clics en cours…"}
        </strong>
        <span>
          {events.length}/{expected.length} appels vérifiés
        </span>
      </div>
      <section className="yk-social-panel" data-proof-claim>
        <h2 className="yk-section-title">Réclamation</h2>
        <div className="mt-5">
          <AchievementCard
            item={claimItem}
            onClaim={async item => {
              record(`claimAchievement:${item.id}`);
              setClaimItem({ ...item, claimedAt: now });
            }}
          />
        </div>
      </section>
      <section className="yk-social-panel" data-proof-wishlist>
        <h2 className="yk-section-title">Retrait Wishlist</h2>
        <WishlistView
          previewCards={[wishlistCards[0]]}
          onRemove={async id => record(`toggleWishlist:${id}`)}
        />
      </section>
      <Topbar
        view="wishlist"
        name="Kitsune"
        karas={4920}
        notifications={notifications}
        onReadAll={() => {}}
        onOpenNotification={async (id, href) =>
          record(`notification:${id}:${href}`)
        }
      />
      <pre id="phase-eight-proof-log">{events.join("\n")}</pre>
    </div>
  );
}
