"use client";
import { CollectionLeaderboardView } from "@/components/collection-leaderboard";
import {
  COLLECTION_SCORE_RULES,
  type CollectionLeaderboard,
  type ScoreBreakdown
} from "@/lib/leaderboard/shared";
const players = ["Nox", "Mikan", "Hikari", "Yuki", "Sky", "Luna"];
const rows = COLLECTION_SCORE_RULES.map(
  ({ label, points, kind }, i): ScoreBreakdown => {
    const count = [845, 251, 119, 78, 26, 12, 4, 1, 1][i],
      doubles = [130, 38, 27, 6, 3, 0, 0, 0, 0][i];
    return {
      rarity: label.split(" ")[0],
      variant:
        kind === "infinity" || kind === "shiny" || kind === "shiny_infinity"
          ? kind
          : "standard",
      points: count * points + (doubles * points) / 5,
      uniqueVariants: count,
      copies: count + doubles,
      duplicatePoints: (doubles * points) / 5
    };
  }
).sort((a, b) => b.points - a.points);
const score = rows.reduce((n, r) => n + r.points, 0) + 30000;
async function preview(
  offset = 0,
  query = "",
  friendsOnly = false
): Promise<CollectionLeaderboard> {
  const all = players.map((pseudo, i) => ({
    userId: String(i),
    position: i + 1,
    pseudo,
    avatarUrl: null,
    score: score + [148030, 72020, 7750, 0, -9160, -38155][i],
    isFriend: i === 1 || i === 4,
    uniqueVariants: 1337,
    infinityVariants: 17,
    shinyVariants: 2
  }));
  const entries = all.filter(
    p =>
      (!friendsOnly || p.isFriend || p.userId === "3") &&
      p.pseudo.toLowerCase().includes(query.trim().toLowerCase())
  );
  return {
    rulesVersion: 2,
    diamondPoints: 30000,
    offset,
    limit: 100,
    entries,
    query,
    friendsOnly,
    topLimit: 100,
    total: entries.length,
    rankedPlayers: all.length,
    cardCounts: Object.fromEntries(
      all.map((p, i) => [
        p.userId,
        {
          sr: 146 + 3 - i,
          ssr: 96 + 3 - i,
          lr: 35 + 3 - i,
          infinity: 17,
          shiny: 2
        }
      ])
    ),
    mine: { ...all[3], isPublic: true, breakdown: rows, diamondCount: 1 }
  };
}
export default function RankingDemo() {
  return (
    <div
      style={{
        maxWidth: 860,
        width: "100%",
        margin: "auto",
        padding: "18px 12px 64px"
      }}
    >
      <p
        style={{
          fontSize: 11,
          color: "#9cadc6",
          letterSpacing: 2,
          marginBottom: 15
        }}
      >
        YOKKAI　/　APERÇU LOCAL · DONNÉES DE DÉMONSTRATION
      </p>
      <CollectionLeaderboardView embedded userId="3" fetchRanking={preview} />
    </div>
  );
}
