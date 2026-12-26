import type { CollectedCard } from "@/lib/data/cards";
import type { TradeContext } from "@/lib/data/trades";

type CatalogueEntry = [
  id: string,
  name: string,
  category: CollectedCard["category"],
  anime: string | null,
  rarity: CollectedCard["rarity"],
  image: string
];

type Copy = [
  instanceId: string,
  cataloguePosition: number,
  flags: number,
  obtainedAt: string,
  customImageUrl: string | null,
  folderId: string | null
];

type CompactContext = Pick<TradeContext, "friend" | "balance"> & {
  catalogue: CatalogueEntry[];
  own: Copy[];
  cosmetics?: Record<string, NonNullable<CollectedCard["cosmetics"]>>;
  mysteryEditions?: Record<string, NonNullable<CollectedCard["mysteryEdition"]>>;
  other: Copy[];
  owned: [cataloguePosition: number, flags: number, count: number][];
  friendOwned?: CompactContext["owned"];
};

type ContextRpc = (
  name: string,
  args: { p_friend_id: string }
) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;

export async function readCompactTradeContext(
  rpc: ContextRpc,
  friendId: string
): Promise<{ context: TradeContext } | { error: string } | null> {
  const { data, error } = await rpc("get_trade_context_compact", {
    p_friend_id: friendId
  });
  if (error) {
    // Older servers can continue using the full response during deployment.
    if (error.code === "PGRST202" || error.code === "42883") return null;
    return { error: error.message ?? "" } as const;
  }

  return { context: expandTradeContext(data) };
}

export function expandTradeContext(data: unknown): TradeContext {
  const compact = data as CompactContext;
  // Only an explicit map certifies that a missing copy is ordinary. On legacy
  // servers and malformed entries, keep the separate verification before send.
  const editions = compact.mysteryEditions;
  const editionFor = (id: string) => {
    if (!editions || typeof editions !== "object" || Array.isArray(editions))
      return;
    if (!Object.hasOwn(editions, id)) return { mysteryEditionChecked: true };
    const origin = editions[id];
    if (
      typeof origin?.closedAt === "string" &&
      Number.isFinite(Date.parse(origin.closedAt)) &&
      typeof origin.participants === "number" &&
      Number.isInteger(origin.participants) &&
      origin.participants >= 100
    )
      return { mysteryEdition: origin };
  };
  const catalogue = compact.catalogue.map(
    ([id, name, category, anime, rarity, image]) => ({
      id,
      name,
      category,
      anime: anime?.trim() || undefined,
      rarity,
      image,
      catalogueImage: image,
      liveFranchise: true
    })
  );
  const expand = ([
    instanceId,
    position,
    flags,
    obtainedAt,
    customImageUrl,
    folderId
  ]: Copy): CollectedCard => ({
    ...catalogue[position],
    ...editionFor(instanceId),
    instanceId,
    obtainedAt,
    customImageUrl,
    folderId,
    cosmetics: compact.cosmetics?.[instanceId],
    shiny: (flags & 1) !== 0,
    isEvolved: (flags & 2) !== 0,
    isFirstOwner: (flags & 4) !== 0,
    ...((flags & 8) !== 0 ? { christmasEffectDisabled: true } : {})
  });
  return {
    friend: compact.friend,
    balance: compact.balance,
    ownCards: compact.own.map(expand),
    friendCards: compact.other.map(expand),
    friendOwnedVariants: compact.friendOwned?.map(
      ([position, flags, count]) => ({
        id: catalogue[position].id,
        rarity: catalogue[position].rarity,
        shiny: (flags & 1) !== 0,
        isEvolved: (flags & 2) !== 0,
        count
      })
    ),
    ownedVariants: compact.owned.map(([position, flags, count]) => ({
      id: catalogue[position].id,
      rarity: catalogue[position].rarity,
      shiny: (flags & 1) !== 0,
      isEvolved: (flags & 2) !== 0,
      count
    }))
  };
}
