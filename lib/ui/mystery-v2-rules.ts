export const editions = ["classic", "premium", "legendary"] as const;
export type Edition = (typeof editions)[number];
export const frequencies = { classic: 80, premium: 17, legendary: 3 } as const;
export function pickEdition(roll: number): Edition {
  let cumulative = 0;
  for (const edition of editions) {
    cumulative += frequencies[edition];
    if (roll < cumulative / 100) return edition;
  }
  throw new RangeError("Expected an edition roll in [0, 1)");
}
export const shinyTiers = [
  { misses: 0, rate: 1 },
  { misses: 5, rate: 3 },
  { misses: 10, rate: 5 },
  { misses: 13, rate: 8 },
  { misses: 15, rate: 10 },
  { misses: 16, rate: 15 },
  { misses: 17, rate: 20 },
  { misses: 18, rate: 30 },
  { misses: 19, rate: 50 },
  { misses: 20, rate: 100 }
] as const;
export const shinyLimit = shinyTiers[shinyTiers.length - 1].misses;
export function shinyRate(misses: number) {
  let rate = 1;
  for (const tier of shinyTiers) if (misses >= tier.misses) rate = tier.rate;
  return rate;
}
export function nextMisses(edition: Edition, misses: number, shiny: boolean) {
  if (edition !== "legendary") return misses;
  return shiny ? 0 : Math.min(shinyLimit, misses + 1);
}
export const lrTiers = [
  { players: 0, classic: 1, premium: 3 },
  { players: 5, classic: 1.5, premium: 4 },
  { players: 10, classic: 2, premium: 5 },
  { players: 15, classic: 3, premium: 7 },
  { players: 20, classic: 5, premium: 10 },
  { players: 30, classic: 8, premium: 15 },
  { players: 50, classic: 12, premium: 25 }
] as const;
export const choiceThreshold = 75;
export const specialThreshold = 100;
export const bonusGoals = [choiceThreshold, specialThreshold];
export const goals = [...lrTiers.slice(1).map(t => t.players), ...bonusGoals];
