export type BinderPrestige = {
  key: string;
  stage: 0 | 1 | 2 | 3;
  maxStage?: PrestigeStage;
  first: string | null;
  firstCard?: import("@/lib/data/cards").PaniniAlbumCard | null;
  second: string | null;
  total: number;
  owned: number;
  ssr: number;
  ssrInfinity: number;
  lr: number;
  lrInfinity: number;
  ready: boolean;
  records?: Partial<
    Record<1 | 2, { rank: number; at: string; reached: number }>
  >;
  worldRank?: number;
  masteredAt?: string;
  karas?: [number, number, number];
  settled?: Partial<Record<1 | 2 | 3, number>>;
  masterTitleId?: string | null;
  masters?: number;
  players?: number;
  masterCard?:
    | (MasterCard & {
        category?: string;
        isEvolved?: boolean;
        shiny?: boolean;
        owned: boolean;
        name: string;
        image: string;
        rarity: import("@/lib/data/cards").Rarity;
      })
    | null;
};

export type AdvancePrestige = (
  key: string,
  stage: number,
  cardId: string | null
) => Promise<BinderPrestige>;

export function prestigeLimit({
  total,
  lr,
  ssr
}: Pick<BinderPrestige, "total" | "lr" | "ssr">): PrestigeStage {
  if (!lr || !ssr) return 1;
  return total < 10 ? 2 : 3;
}

export function prestigeActive(state: BinderPrestige | null | undefined) {
  return (
    !!state && state.stage > 0 && state.total > 0 && state.owned === state.total
  );
}

export function hasPrestige(
  state: BinderPrestige | null | undefined,
  id: string,
  rarity: string
) {
  return (
    !!state &&
    prestigeActive(state) &&
    (state.stage === 3 ||
      (state.stage === 2 && rarity === "LR") ||
      state.first === id ||
      state.second === id)
  );
}

export type MasterFrame = "solstice";
export type MasterCard = {
  cardId: string;
  frame: MasterFrame;
};
export type SetMasterCard = (
  key: string,
  cardId: string
) => Promise<BinderPrestige>;
export function masterCardFor(
  state: BinderPrestige | null | undefined,
  id: string
) {
  const masterCard = state?.masterCard;
  return prestigeActive(state) &&
    state?.stage === 3 &&
    masterCard?.owned &&
    masterCard.cardId === id
    ? masterCard
    : undefined;
}

export type PrestigeStage = 1 | 2 | 3;
export type PrestigeBoardPage = {
  total: number;
  myRank: number | null;
  myIndex: number | null;
  items: {
    playerId: string;
    rank: number;
    name: string;
    avatar: string | null;
    profileStyle?: import("@/components/styled-player-name").PlayerCosmetics;
    at: string;
    mine: boolean;
  }[];
};
export type LoadPrestigeBoard = (
  key: string,
  stage: PrestigeStage,
  offset: number,
  limit: number
) => Promise<PrestigeBoardPage>;

export type PrestigePlayer = PrestigeBoardPage["items"][number];
export type BoardPreview = {
  load: LoadPrestigeBoard;
  cards: typeof import("@/lib/data/profile").getFriendPaniniAlbumCardsPage;
  profile: (
    player: PrestigePlayer
  ) => import("@/components/profile").ProfileAdapter;
};
