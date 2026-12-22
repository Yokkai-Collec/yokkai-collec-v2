import type { Missions } from "@/lib/data/missions";
import type { Achievement } from "@/lib/data/achievements";
const now = "2026-11-10T10:00:00Z";
export const marketAchievement: Achievement = {
  id: "market",
  section: "market",
  title: "Premier pas dans le marché",
  description: "Remporter votre première enchère",
  conditionType: "auctions_won",
  conditionValue: 1,
  conditionCategory: null,
  karasReward: 100,
  progressCurrent: 1,
  progressTarget: 1,
  progressLabel: null,
  completedAt: "2026-11-10T10:00:00Z",
  claimedAt: null
};

export const achievements: Achievement[] = [
  {
    id: "packs",
    section: "packs",
    title: "Ouvreur frénétique",
    description: "Ouvrir 10 boosters réguliers",
    conditionType: "regular_packs_opened",
    conditionValue: 10,
    conditionCategory: null,
    karasReward: 250,
    progressCurrent: 7,
    progressTarget: 10,
    progressLabel: null,
    completedAt: null,
    claimedAt: null
  },
  marketAchievement,
  {
    id: "legend",
    section: "collection",
    title: "Légende du Tantō",
    description: "Obtenir votre première carte LR",
    conditionType: "first_lr_card",
    conditionValue: 1,
    conditionCategory: null,
    karasReward: 1000,
    progressCurrent: 1,
    progressTarget: 1,
    progressLabel: null,
    completedAt: now,
    claimedAt: now
  },
  {
    id: "trades",
    section: "social",
    title: "Échangeur équitable",
    description: "Conclure 5 échanges entre amis",
    conditionType: "trades_completed",
    conditionValue: 5,
    conditionCategory: null,
    karasReward: 300,
    progressCurrent: 2,
    progressTarget: 5,
    progressLabel: null,
    completedAt: null,
    claimedAt: null
  },
  ...tiers("collector", "collection", [10, 50, 250, 1000], 62),
  ...tiers("pack-opener", "packs", [10, 100, 500], 100),
  ...tiers("completionist", "collection", [25, 50, 100], 31, "Anime"),
  ...tiers("merchant", "market", [5, 25], 0),
  {
    ...tiers("secret", "secret", [1], 0)[0],
    id: "secret-one",
    secret: true
  },
  {
    ...tiers("fan", "pro", [10], 4)[0],
    proRequired: true,
    locked: true
  }
];
function tiers(
  family: string,
  section: string,
  targets: number[],
  current: number,
  conditionCategory: string | null = null
): Achievement[] {
  return targets.map((target, index) => ({
    id: `${family}-${target}`,
    family,
    section,
    title: family,
    description: "",
    conditionType: family,
    conditionValue: target,
    conditionCategory,
    karasReward: 100 * (index + 1),
    progressCurrent: Math.min(current, target),
    progressTarget: target,
    progressLabel: null,
    completedAt: current >= target ? now : null,
    claimedAt: current >= target && index === 0 ? now : null
  }));
}
// Fixed clock: a live one would differ between server render and hydration.

export function previewMissions(complete: boolean): Missions {
  const daily: [string, string, number, number, number][] = [
    ["packs", "regular_packs_opened", 5, 15, 10],
    ["packs", "regular_packs_opened", 15, 20, 10],
    ["packs", "regular_packs_opened", 30, 30, 10],
    ["packs", "decision_days", 1, 15, 1],
    ["collection", "sr_acquired", 3, 15, 3],
    ["collection", "ssr_acquired", 1, 30, 0],
    ["collection", "cards_destroyed", 10, 15, 3],
    ["collection", "wishlist_added", 1, 15, 0],
    ["collection", "new_cards", 10, 20, 8],
    ["market", "bids_placed", 1, 20, 0],
    ["market", "auctions_listed", 1, 20, 0],
    ["social", "friend_requests", 1, 15, 0],
    ["social", "friend_visits", 1, 15, 1],
    ["social", "trades_proposed", 1, 20, 0]
  ];
  const weekly: typeof daily = [
    ["packs", "regular_packs_opened", 100, 10, 90],
    ["packs", "regular_packs_opened", 250, 15, 90],
    ["packs", "decision_days", 7, 25, 2],
    ["collection", "cards_destroyed", 100, 10, 100],
    ["collection", "new_cards", 50, 10, 50],
    ["collection", "ssr_acquired", 3, 15, 3],
    ["collection", "lr_acquired", 1, 25, 1],
    ["missions", "daily_full", 3, 10, 2],
    ["missions", "daily_full", 6, 25, 2],
    ["market", "auctions_sold", 2, 15, 1],
    ["market", "auctions_won", 1, 15, 1],
    ["social", "trades_completed", 1, 15, 0]
  ];
  return {
    serverNow: "2026-11-10T10:00:00Z",
    launchAt: "2026-11-09T19:00:00Z",
    active: true,
    pro: true,
    periods: (["daily", "weekly"] as const).map(period => {
      const missions = (period === "daily" ? daily : weekly).map(
        ([category, metric, target, points, current]) => ({
          id: metric + target,
          category,
          metric,
          target,
          points,
          current:
            complete &&
            (metric === "ssr_acquired" ||
              metric === "new_cards" ||
              metric === "regular_packs_opened" ||
              metric === "auctions_sold")
              ? target
              : Math.min(target, current)
        })
      );
      const points = Math.min(
        100,
        missions.reduce(
          (sum, m) => sum + (m.current >= m.target ? m.points : 0),
          0
        )
      );
      return {
        period,
        startAt: "2026-11-09T19:00:00Z",
        endsAt:
          period === "daily" ? "2026-11-10T19:00:00Z" : "2026-11-16T19:00:00Z",
        missions,
        points,
        milestones: (period === "daily"
          ? [
              [20, 23],
              [50, 38],
              [80, 45],
              [100, 60]
            ]
          : [
              [20, 75],
              [40, 113],
              [60, 150],
              [80, 188],
              [100, 375]
            ]
        ).map(([points, reward]) => ({
          points,
          reward,
          claimedAt:
            complete || points < (period === "daily" ? 50 : 60) ? now : null
        }))
      };
    })
  };
}
