// Standalone demo. Leading bids and simulated results stay in the browser.
import {
  type Edition,
  entryCutoffSeconds,
  entryWarningSeconds,
  responseSeconds,
  lowChance,
  windLrShare,
  type MysteryRates,
  type SecondWindFrom
} from "@/lib/ui/mystery-v2-rules";
export * from "@/lib/ui/mystery-v2-rules";
export const balance = 9480;
// The optional third value is completed PRO months, including the first month at 0.
export const players = [
  ["Termistorm", "premium-examples/bbdou-card-8.png", 7],
  ["Kitsune", "landing/levi.webp"],
  ["Moka", "premium-examples/bbdou-card-10.jpeg", 10],
  ["Kaizen", "premium-examples/bbdou-card-3.png"],
  ["Nox", "premium-examples/bbdou-card-1.png", 0],
  ["Sora", "landing/gojou.webp"]
] as const;
export const me = -1;
const viewer = ["Bbdou", "premium-examples/bbdou-avatar.jpeg", 12] as const;
export function demoBidder(index: number) {
  const [name, image, proMonths] = index === me ? viewer : players[index];
  return {
    name,
    avatarUrl: "/assets/" + image,
    proMonths,
    proStreak: proMonths
  };
}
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
  seconds = 5077,
  now = Date.now()
) {
  const scheduledEndsAt = now + seconds * 1000;
  return {
    edition,
    misses,
    seconds,
    scheduledEndsAt,
    closesAt: scheduledEndsAt,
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
export function drawCard(
  { baseLr, shiny, baseR, secondWind, ssrIfNotLr }: MysteryRates,
  draw: number[]
) {
  if (draw[0] < baseLr / 100) {
    return {
      rarity: "LR",
      shiny: draw[1] < shiny / 100,
      secondWindFrom: null
    } as const;
  }
  if (draw[2] < ssrIfNotLr / 100) {
    return { rarity: "SSR", shiny: false, secondWindFrom: null } as const;
  }
  const from: SecondWindFrom =
    draw[3] < baseR / lowChance(baseLr, ssrIfNotLr) ? "R" : "SR";
  const upgraded = draw[4] < secondWind / 100;
  return {
    rarity: upgraded ? (draw[5] < 1 - windLrShare ? "SSR" : "LR") : from,
    shiny: false,
    secondWindFrom: upgraded ? from : null
  } as const;
}
export function bid(
  state: Auction,
  amount: number,
  player = me,
  now = Date.now()
) {
  const firstBid = !state.bids.some(b => b.player === player);
  if (
    now >= state.closesAt ||
    (firstBid && now >= state.scheduledEndsAt - entryCutoffSeconds * 1000) ||
    !Number.isSafeInteger(amount) ||
    amount < state.bids[0].amount + 10 ||
    (player === me && (!state.discordVerified || amount > balance))
  )
    return state;
  const closesAt =
    state.bids[0].player === player
      ? state.closesAt
      : Math.max(state.closesAt, now + responseSeconds * 1000);
  const seconds = Math.ceil((closesAt - now) / 1000);
  // Keep the ages of past offers relative to the original 21:00 clock.
  const at = Math.ceil((state.scheduledEndsAt - now) / 1000);
  return {
    ...state,
    closesAt,
    seconds,
    count: state.count + Number(firstBid),
    joined: state.joined || player === me,
    bids: [{ player, amount, at }, ...state.bids]
  };
}

export function skipTo(state: Auction, seconds: number, now = Date.now()) {
  const closesAt = Math.min(state.closesAt, now + seconds * 1000);
  const scheduledEndsAt = state.scheduledEndsAt - (state.closesAt - closesAt);
  return tick({ ...state, closesAt, scheduledEndsAt }, now);
}

export const finaleScenes = [
  "warning",
  "spectator",
  "finalist",
  "lastMinute",
  "sudden",
  "highBid"
] as const;
export type FinaleScene = (typeof finaleScenes)[number];

// Each shortcut builds a fresh, replayable scenario. Qualifying bids are
// placed before the cutoff, even when entering a scene during overtime.
export function previewFinale(
  scene: FinaleScene,
  edition: Edition,
  misses: number,
  discordVerified: boolean,
  count = 29,
  now = Date.now()
) {
  const seconds = {
    warning: entryWarningSeconds,
    spectator: entryCutoffSeconds,
    finalist: entryCutoffSeconds,
    lastMinute: responseSeconds,
    sudden: 10,
    highBid: entryCutoffSeconds
  }[scene];
  const scheduledEndsAt = now + seconds * 1000;
  const joined =
    discordVerified && scene !== "warning" && scene !== "spectator";
  const initialSeconds = Math.max(seconds, entryCutoffSeconds + 90);
  const initial = scheduledEndsAt - initialSeconds * 1000;
  let state = {
    ...start(edition, misses, initialSeconds, initial),
    discordVerified
  };
  if (joined) state = bid(state, 1260, me, initial);
  if (joined || scene === "highBid") {
    state = bid(
      state,
      scene === "highBid" ? 100_000 : 1270,
      0,
      initial + 30000
    );
  }
  state = withParticipants(state, count);
  return scene === "sudden"
    ? bid(state, state.bids[0].amount + 10, 1, now)
    : tick(state, now);
}
