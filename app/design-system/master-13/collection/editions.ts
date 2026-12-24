// Illustrative auction history for Akira's local collection only.
type Edition = {
  date: string;
  participants: number;
  firstOwner: string;
  serial: number;
  copies: number;
  infinity?: boolean;
};

export const editions: Record<string, Edition> = {
  "HINATA HYUUGA": {
    date: "2026-12-11",
    participants: 143,
    firstOwner: "Akira",
    serial: 3,
    copies: 5,
    infinity: true
  },
  "ITACHI UCHIHA": {
    date: "2026-12-09",
    participants: 126,
    firstOwner: "Moka",
    serial: 2,
    copies: 7
  },
  "NICO ROBIN": {
    date: "2026-12-20",
    participants: 177,
    firstOwner: "Akira",
    serial: 1,
    copies: 2
  },
  BROOK: {
    date: "2026-12-05",
    participants: 118,
    firstOwner: "Kitsune",
    serial: 7,
    copies: 12,
    infinity: true
  },
  GAARA: {
    date: "2026-12-14",
    participants: 105,
    firstOwner: "Akira",
    serial: 5,
    copies: 9
  },
  "HANCOCK BOA": {
    date: "2026-12-18",
    participants: 151,
    firstOwner: "Moka",
    serial: 4,
    copies: 8
  }
};
