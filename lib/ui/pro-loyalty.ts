// Ordered by completed subscription months, starting at activation.
export const ranks = [
  {
    name: "Azur",
    month: 0,
    src: "/loyalty/azur.svg",
    color: "#78a5ff"
  },
  {
    name: "Bronze",
    month: 1,
    src: "/loyalty/bronze.svg",
    color: "#fa9658"
  },
  {
    name: "Argent",
    month: 2,
    src: "/loyalty/argent.svg",
    color: "#c4e1fc"
  },
  {
    name: "Or",
    month: 3,
    src: "/loyalty/or.svg",
    color: "#ffca53"
  },
  {
    name: "Platine",
    month: 4,
    src: "/loyalty/platine.svg",
    color: "#36dcff"
  },
  {
    name: "Améthyste",
    month: 5,
    src: "/loyalty/amethyste.svg",
    color: "#cc78ff"
  },
  {
    name: "Émeraude",
    month: 6,
    src: "/loyalty/emeraude.svg",
    color: "#34ecae"
  },
  {
    name: "Diamant",
    month: 7,
    src: "/loyalty/diamant.svg",
    color: "#8cddff"
  },
  {
    name: "Rubis",
    month: 8,
    src: "/loyalty/rubis.svg",
    color: "#ff5579"
  },
  {
    name: "Shinobi",
    month: 9,
    src: "/loyalty/shinobi.svg",
    color: "#dedddd"
  },
  {
    name: "Lotus",
    color: "#ff9ac9",
    src: "/loyalty/lotus.svg",
    month: 10
  },
  {
    name: "Séraphin",
    month: 11,
    src: "/loyalty/seraphin.svg",
    color: "#ff83bc"
  },
  {
    name: "Monarque",
    month: 12,
    src: "/loyalty/monarque.svg",
    color: "#eedacf"
  }
] as const;
export function tierIndex(months: number) {
  return Number.isInteger(months) && months > 0
    ? Math.min(months, ranks.length - 1)
    : 0;
}

export function displayedTier(
  months: number,
  badgeMonth?: number | null,
  allowHigher = false
) {
  const earned = tierIndex(months);
  return badgeMonth != null &&
    Number.isInteger(badgeMonth) &&
    badgeMonth >= 0 &&
    badgeMonth < ranks.length &&
    (allowHigher || badgeMonth <= earned)
    ? badgeMonth
    : earned;
}
