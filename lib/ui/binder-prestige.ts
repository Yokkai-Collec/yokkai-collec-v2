export type BinderPrestige = {
  key: string;
  stage: 0 | 1 | 2 | 3;
  first: string | null;
  second: string | null;
  total: number;
  owned: number;
  ssr: number;
  ssrInfinity: number;
  lr: number;
  lrInfinity: number;
  ready: boolean;
  worldRank?: number;
  masteredAt?: string;
  masters?: number;
  players?: number;
  masterCard?:
    | (MasterCard & {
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

export function hasPrestige(
  state: Pick<BinderPrestige, "stage" | "first" | "second"> | null | undefined,
  id: string,
  rarity: string
) {
  return (
    !!state &&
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
  return state?.stage === 3 && masterCard?.owned && masterCard.cardId === id
    ? masterCard
    : undefined;
}
