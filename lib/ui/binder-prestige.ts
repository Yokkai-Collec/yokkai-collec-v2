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
};

export type AdvancePrestige = (
  key: string,
  stage: number,
  cardId: string | null
) => Promise<BinderPrestige>;

export function hasPrestige(
  state: BinderPrestige | null | undefined,
  id: string
) {
  return (
    !!state && (state.stage === 3 || state.first === id || state.second === id)
  );
}
