export const editions = ["classic", "premium", "legendary"] as const;
export const entryWarningSeconds = 600;
export const entryCutoffSeconds = 300;
export const responseSeconds = 60;

export const durationSeconds = (21 - 12) * 3600;
export const clues = [durationSeconds / 2, 7200] as const;
export function time(seconds: number) {
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60
  ]
    .map(n => String(n).padStart(2, "0"))
    .join(":");
}

export function finalePhase(seconds: number, extended: boolean) {
  if (seconds <= 0) return "ended";
  if (extended) return "sudden";
  if (seconds <= entryCutoffSeconds) return "locked";
  if (seconds <= entryWarningSeconds) return "warning";
  return "open";
}
export type FinalePhase = ReturnType<typeof finalePhase>;

export type Edition = (typeof editions)[number];
export const frequencies = { classic: 70, premium: 25, legendary: 5 } as const;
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
export const choiceThreshold = 75;
export const specialThreshold = 100;
export const bonusGoals = [choiceThreshold, specialThreshold];

// The R column is unconditional before Second Wind. SSR is conditional on
// missing LR. The remaining probability goes to SR.
const tiers = [
  { players: 0, classic: 1, premium: 3, r: 60, ssr: 4, premiumSsr: 8, wind: 0 },
  {
    players: 5,
    classic: 1.5,
    premium: 4,
    r: 55,
    ssr: 4,
    premiumSsr: 8,
    wind: 0
  },
  {
    players: 10,
    classic: 2,
    premium: 5,
    r: 50,
    ssr: 4,
    premiumSsr: 8,
    wind: 0
  },
  {
    players: 15,
    classic: 3,
    premium: 7,
    r: 40,
    ssr: 4,
    premiumSsr: 8,
    wind: 0
  },
  {
    players: 20,
    classic: 5,
    premium: 10,
    r: 30,
    ssr: 6,
    premiumSsr: 12,
    wind: 0
  },
  {
    players: 30,
    classic: 8,
    premium: 15,
    r: 20,
    ssr: 6,
    premiumSsr: 16,
    wind: 10
  },
  {
    players: 50,
    classic: 12,
    premium: 25,
    r: 0,
    ssr: 6,
    premiumSsr: 19,
    wind: 12
  },
  {
    players: choiceThreshold,
    classic: 12,
    premium: 25,
    r: 0,
    ssr: 6,
    premiumSsr: 21,
    wind: 15
  }
] as const;
export const windLrShare = 0.25;
// All public rates are percentages. Retain the full precision of the SQL weights.
const pct = (n: number) => Number(n.toFixed(6));
export function lowChance(baseLr: number, ssrIfNotLr: number) {
  return pct((100 - baseLr) * (1 - ssrIfNotLr / 100));
}
export function odds({
  edition,
  count,
  misses = 0
}: {
  edition: Edition;
  count: number;
  misses?: number;
}) {
  const tier = tiers.filter(t => t.players <= count).at(-1) ?? tiers[0];
  const classic = edition === "classic";
  const legendary = edition === "legendary";
  const special = count >= specialThreshold;
  const initialLr = legendary ? 100 : tier[edition];
  const conditional = legendary ? 0 : classic ? tier.ssr : tier.premiumSsr;
  const low = lowChance(initialLr, conditional);
  const wind = classic ? tier.wind : 0;
  // At 100 the R/SR path closes. Transfer its LR contribution to the direct
  // draw so that the guarantee never takes away an earned LR chance.
  const lr = pct(initialLr + ((low * wind) / 100) * windLrShare);
  const secondWind = special ? 0 : wind;
  const baseR = classic && !special ? tier.r : 0;
  const r = pct(baseR * (1 - secondWind / 100));
  const sr = special ? 0 : pct((low - baseR) * (1 - secondWind / 100));
  return {
    lr,
    ssr: pct(100 - lr - r - sr),
    sr,
    r,
    baseLr: special ? lr : initialLr,
    baseR,
    secondWind,
    ssrIfNotLr: special && !legendary ? 100 : conditional,
    minimum: legendary ? "LR" : special ? "SSR" : baseR > 0 ? "R" : "SR",
    shiny: legendary ? shinyRate(misses) : 0,
    doubleChoice: count >= choiceThreshold,
    special
  } as const;
}
export type MysteryRates = ReturnType<typeof odds>;
export type SecondWindFrom = "R" | "SR" | null;
export const allTiers = [...tiers.map(t => t.players), specialThreshold].map(
  players => {
    const classic = odds({ edition: "classic", count: players });
    return {
      players,
      classic: classic.lr,
      premium: odds({ edition: "premium", count: players }).lr,
      secondWind: classic.secondWind
    };
  }
);
// 75 and 100 have their own illustrated milestone buttons.
export const lrTiers = allTiers.filter(tier => tier.players < choiceThreshold);
export const windTiers = allTiers.filter(tier => tier.secondWind > 0);
export const goals = allTiers.slice(1).map(tier => tier.players);
