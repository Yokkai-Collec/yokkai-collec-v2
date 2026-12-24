// Standalone demo. Leading bids and simulated results stay in the browser.
export const editions = ["classic", "premium", "legendary"] as const;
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
const lrTiers = [
  { players: 0, classic: 3, premium: 8 },
  { players: 5, classic: 4, premium: 10 },
  { players: 10, classic: 5, premium: 12 },
  { players: 15, classic: 7, premium: 15 },
  { players: 20, classic: 10, premium: 20 },
  { players: 30, classic: 15, premium: 30 },
  { players: 50, classic: 25, premium: 50 }
] as const;
export const choiceThreshold = 75;
export const specialThreshold = 100;
export const bonusGoals = [choiceThreshold, specialThreshold];
export const goals = [...lrTiers.slice(1).map(t => t.players), ...bonusGoals];
export const balance = 9480;
export const players = [
  ["Akira", "premium-examples/bbdou-card-8.png"],
  ["Kitsune", "landing/levi.webp"],
  ["Moka", "premium-examples/bbdou-card-10.jpeg"],
  ["Kaizen", "premium-examples/bbdou-card-3.png"],
  ["Nox", "premium-examples/bbdou-card-1.png"],
  ["Sora", "landing/gojou.webp"]
] as const;
export const me = -1;
export const clues = [12600, 7200, 1800] as const;
export const prizes = {
  classic: {
    series: "Naruto",
    cards: [
      { name: "Madara Uchiha", image: "premium-examples/bbdou-card-1.png" },
      {
        name: "Sasuke Uchiha",
        image: "events/blackout/cards/sasuke-uchiha.webp"
      }
    ]
  },
  premium: {
    series: "Jujutsu Kaisen",
    cards: [
      { name: "Satoru Gojo", image: "landing/gojou.webp" },
      {
        name: "Ryomen Sukuna",
        image: "events/blackout/cards/ryomen-sukuna.webp"
      }
    ]
  },
  legendary: {
    series: "Attack on Titan",
    cards: [
      { name: "Levi Ackerman", image: "landing/levi.webp" },
      { name: "Eren Yeager", image: "events/blackout/cards/eren-yeager.webp" }
    ]
  }
} as const;
export function start(
  edition: Edition = "legendary",
  misses = 19,
  seconds = 5077
) {
  return {
    edition,
    misses,
    seconds,
    closesAt: Date.now() + seconds * 1000,
    count: 29,
    discordVerified: true,
    joined: false,
    bids: [1250, 1200, 1100, 1050, 950, 900].map((amount, player) => ({
      player,
      amount,
      at: seconds + [28, 85, 180, 302, 472, 586][player]
    }))
  };
}
export type Auction = ReturnType<typeof start>;

export function withParticipants(auction: Auction, count: number) {
  const known = new Set(auction.bids.map(b => b.player)).size;
  return { ...auction, count: Math.max(known, count) };
}
export function tick(auction: Auction, now: number) {
  const seconds = Math.max(0, Math.ceil((auction.closesAt - now) / 1000));
  return seconds === auction.seconds ? auction : { ...auction, seconds };
}
export function odds({
  count,
  edition,
  misses
}: Pick<Auction, "count" | "edition" | "misses">) {
  let lr = 100;
  if (edition !== "legendary") {
    for (const tier of lrTiers) if (count >= tier.players) lr = tier[edition];
  }
  const ssrIfNotLr =
    lr === 100
      ? 0
      : count >= specialThreshold
        ? 100
        : (edition === "premium" ? 20 : 10) + (count >= 20 ? 5 : 0);
  const shiny = edition === "legendary" ? shinyRate(misses) : 0;
  const minimum =
    lr === 100
      ? "LR"
      : count >= specialThreshold
        ? "SSR"
        : edition === "premium"
          ? "SR"
          : "R";
  return {
    lr,
    shiny,
    ssrIfNotLr,
    minimum,
    doubleChoice: count >= choiceThreshold
  } as const;
}
export function drawCard(
  { lr, shiny, minimum, ssrIfNotLr }: ReturnType<typeof odds>,
  draw: number[]
) {
  const rarity =
    draw[0] < lr / 100 ? "LR" : draw[2] < ssrIfNotLr / 100 ? "SSR" : minimum;
  return {
    rarity,
    shiny: minimum === "LR" && rarity === "LR" && draw[1] < shiny / 100
  } as const;
}
export function time(seconds: number) {
  return [
    Math.floor(seconds / 3600),
    Math.floor(seconds / 60) % 60,
    seconds % 60
  ]
    .map(n => String(n).padStart(2, "0"))
    .join(":");
}
export function bid(state: Auction, amount: number, player = me) {
  if (
    !state.seconds ||
    state.bids[0].player === player ||
    !Number.isSafeInteger(amount) ||
    amount < state.bids[0].amount + 10 ||
    (player === me && (!state.discordVerified || amount > balance))
  )
    return state;
  const firstBid = !state.bids.some(b => b.player === player);
  return {
    ...state,
    count: state.count + Number(firstBid),
    joined: state.joined || player === me,
    bids: [{ player, amount, at: state.seconds }, ...state.bids]
  };
}
