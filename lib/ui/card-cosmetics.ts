export const CARD_COSMETIC_KINDS = ["animation", "filter", "back"] as const;
export type CardCosmeticKind = (typeof CARD_COSMETIC_KINDS)[number];

export const CARD_COSMETIC_TIERS = ["ssr", "lr", "special"] as const;
export type CardCosmeticTier = (typeof CARD_COSMETIC_TIERS)[number];

export const CARD_REFLECTION_COLORS = [
  "violet",
  "blue",
  "red",
  "gold"
] as const;
type CardReflectionColor = "original" | (typeof CARD_REFLECTION_COLORS)[number];
type CardLightningColor =
  "white" | "violet" | "blue" | "gold" | "red" | "black";
type InfinityRarity = "SSR" | "LR";
const HALO_COLORS = [
  "blue",
  "violet",
  "red",
  "gold",
  "green",
  "black"
] as const;
type CardHaloColor = "spectral" | (typeof HALO_COLORS)[number];

const LIGHTNING_COLORS = [
  "white",
  "violet",
  "blue",
  "gold",
  "red",
  "black"
] as const;
const INFINITY_RARITIES = ["LR", "SSR"] as const;

export const CARD_SHOWCASE_SCENES = [
  "velvet",
  "cyber",
  "lightning",
  "mist",
  "sakura",
  "love",
  "sparkles",
  "rain",
  "embers",
  "frost",
  "feathers",
  "vhs"
] as const;
export type CardShowcaseScene = (typeof CARD_SHOWCASE_SCENES)[number];

export function reflectionCosmeticId(color: CardReflectionColor) {
  return `infinity_reflection_${color}`;
}

type CardCosmeticDisplay = {
  kind: CardCosmeticKind;
  tier?: CardCosmeticTier;
  effectId?: string;
  infinityRarity?: InfinityRarity;
  lightningColor?: CardLightningColor;
  reflectionColor?: CardReflectionColor;
  showcaseScene?: CardShowcaseScene | "christmas" | "comet" | "prism";
  frameHalo?: true;
  haloColor?: CardHaloColor;
  crackedGlass?: true;
};

const BASE_CARD_COSMETICS: Readonly<Record<string, CardCosmeticDisplay>> = {
  comet: { kind: "animation", showcaseScene: "comet" },
  prism: { kind: "animation", showcaseScene: "prism" },
  prism_sweep: { kind: "animation" },
  ember_aura: { kind: "animation" },
  frame_halo: { kind: "animation", frameHalo: true, haloColor: "spectral" },
  cracked_glass: { kind: "animation", crackedGlass: true },
  burned_card: { kind: "animation" },
  christmas_frame_lr: {
    kind: "animation",
    showcaseScene: "christmas",
    effectId: "christmas_frame",
    tier: "lr"
  },
  ...Object.fromEntries(
    INFINITY_RARITIES.flatMap(infinityRarity => {
      const suffix = infinityRarity === "SSR" ? "_ssr" : "";
      return [
        ...LIGHTNING_COLORS.map(lightningColor => [
          `infinity_lightning${lightningColor === "white" ? "" : `_${lightningColor}`}${suffix}`,
          {
            kind: "animation",
            tier: "special",
            infinityRarity,
            lightningColor
          } as const
        ]),
        ...(["original", ...CARD_REFLECTION_COLORS] as const).map(
          reflectionColor => [
            `${reflectionCosmeticId(reflectionColor)}${suffix}`,
            {
              kind: "animation",
              tier: "special",
              infinityRarity,
              reflectionColor
            } as const
          ]
        )
      ];
    })
  ),
  ...Object.fromEntries(
    CARD_SHOWCASE_SCENES.map(scene => [
      `showcase_${scene}`,
      { kind: "animation", showcaseScene: scene } as const
    ])
  ),
  silver_screen: { kind: "filter", tier: "ssr" },
  violet_dusk: { kind: "filter", tier: "lr" },
  bleach_back: { kind: "back" },
  naruto_back: { kind: "back" },
  one_piece_back: { kind: "back" },
  obsidian_seal: { kind: "back" },
  astral_atlas: { kind: "back" },
  violet_mist: { kind: "back" },
  midnight_sakura: { kind: "back" },
  eclipse: { kind: "back" },
  capsule_corp: { kind: "back" },
  survey_corps: { kind: "back" },
  blood_moon: { kind: "back" },
  hunter_license: { kind: "back" },
  christmas_star: { kind: "back" }
};

const RARITY_PRICED_ANIMATIONS = [
  "burned_card",
  "showcase_vhs",
  "showcase_sakura",
  "showcase_love",
  "showcase_sparkles",
  "showcase_rain",
  "showcase_frost",
  "cracked_glass",
  "showcase_embers",
  "showcase_cyber",
  "frame_halo"
] as const;

export const CARD_COSMETIC_DISPLAY: Readonly<
  Record<string, CardCosmeticDisplay>
> = {
  ...BASE_CARD_COSMETICS,
  ...Object.fromEntries(
    RARITY_PRICED_ANIMATIONS.flatMap(effectId =>
      (["ssr", "lr"] as const).map(tier => [
        `${effectId}_${tier}`,
        {
          ...BASE_CARD_COSMETICS[effectId],
          effectId,
          tier
        }
      ])
    )
  ),
  ...Object.fromEntries(
    HALO_COLORS.flatMap(haloColor =>
      (["ssr", "lr"] as const).map(tier => [
        `frame_halo_${haloColor}_${tier}`,
        {
          kind: "animation",
          frameHalo: true,
          effectId: "frame_halo",
          tier,
          haloColor
        }
      ])
    )
  )
};

export function cosmeticNameId(id: string) {
  const display = CARD_COSMETIC_DISPLAY[id];
  return (
    display?.effectId ??
    (display?.infinityRarity === "SSR" ? id.slice(0, -4) : id)
  );
}

export function cosmeticLabelRarity(id: string) {
  const display = CARD_COSMETIC_DISPLAY[id];
  return (
    display?.infinityRarity ??
    (display?.effectId ? display.tier?.toUpperCase() : undefined)
  );
}

export function cardCosmeticEligibility(id: string) {
  const display = CARD_COSMETIC_DISPLAY[id];
  if (display?.infinityRarity) {
    return display.infinityRarity === "SSR"
      ? "infinitySsrEligibility"
      : "infinityLrEligibility";
  }
  if (display?.tier === "ssr") return "ssrEligibility";
  if (display?.tier === "lr") return "lrEligibility";
  return "allCardsEligibility";
}

export function canEquipCardCosmetic(
  id: string | null,
  rarity: string,
  isEvolved: boolean
) {
  if (!id) return true;
  if (id === "christmas_frame_ssr") return false;
  const display = CARD_COSMETIC_DISPLAY[id];
  if (display?.infinityRarity)
    return isEvolved && rarity === display.infinityRarity;
  return !display?.tier || rarity.toLowerCase() === display.tier;
}

export type PerCardCosmeticKind = Exclude<CardCosmeticKind, "back">;
export type CardCosmeticSlot = PerCardCosmeticKind | "finish";
export type CardCosmeticLoadout = Partial<Record<CardCosmeticSlot, string>>;
export type CardCosmeticChanges = Partial<
  Record<CardCosmeticSlot, string | null>
> & { christmas?: "enabled" | "disabled" };

export function cardCosmeticPreviewLoadout(id: string): CardCosmeticLoadout {
  return CARD_COSMETIC_DISPLAY[id]?.kind === "filter"
    ? { filter: id }
    : { animation: id };
}

export function normalizeCardCosmetics(loadout?: CardCosmeticLoadout) {
  if (loadout?.animation === "christmas_frame_ssr")
    return { finish: loadout.finish, filter: loadout.filter };
  if (!loadout?.animation || !cardCosmeticFinish(loadout.animation))
    return loadout;
  return {
    finish: loadout.finish ?? loadout.animation,
    filter: loadout.filter
  };
}
export type CardCosmeticColorFamily = "reflection" | "lightning" | "halo";

export function cardCosmeticFinish(id: string) {
  const cosmetic = CARD_COSMETIC_DISPLAY[id];
  if (cosmetic?.haloColor)
    return { family: "halo", color: cosmetic.haloColor } as const;
  if (cosmetic?.reflectionColor)
    return { family: "reflection", color: cosmetic.reflectionColor } as const;
  if (cosmetic?.lightningColor)
    return { family: "lightning", color: cosmetic.lightningColor } as const;
}

export function cosmeticOfferAnchor(id: string) {
  const display = CARD_COSMETIC_DISPLAY[id];
  return `shop-cosmetic-${display?.tier === "ssr" ? (display.effectId ?? id) : id}`;
}

export type CosmeticCollectionFilter = { id: string; equippedOnly: boolean };

export function cosmeticCollectionHref(filter: CosmeticCollectionFilter) {
  const params = new URLSearchParams({ cosmetic: filter.id });
  if (filter.equippedOnly) params.set("equipped", "1");
  return `/collection?${params}`;
}

export function readCosmeticCollectionFilter(
  params: URLSearchParams
): CosmeticCollectionFilter | null {
  const id = params.get("cosmetic");
  if (
    !id ||
    !Object.hasOwn(CARD_COSMETIC_DISPLAY, id) ||
    CARD_COSMETIC_DISPLAY[id].kind === "back"
  )
    return null;
  return { id, equippedOnly: params.get("equipped") === "1" };
}

export const CARD_COSMETIC_COLOR_ORDER = [
  "original",
  "spectral",
  "white",
  "blue",
  "violet",
  "red",
  "gold",
  "green",
  "black"
];

export function replayCardCosmeticColor(
  preview: Element | null | undefined,
  family: CardCosmeticColorFamily
) {
  if (
    !preview ||
    family === "halo" ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  // Seek to the reflection sweep or the central strike of the lightning cycle.
  const [selector, progress] =
    family === "reflection"
      ? ([".yk-evolved-scan", 0.44] as const)
      : ([".yk-evolved-lightning", 0.88] as const);
  for (const layer of preview.querySelectorAll(selector)) {
    for (const animation of layer.getAnimations({ subtree: true })) {
      const duration = animation.effect?.getTiming().duration;
      if (typeof duration === "number")
        animation.currentTime = duration * progress;
    }
  }
}

export type CardCosmeticCopies = {
  quantity: number;
  available: number;
  unlimited?: boolean;
};
export type CardCosmeticInventory = {
  copies: Record<string, CardCosmeticCopies>;
  equipped: Record<string, CardCosmeticLoadout>;
  specialEditions?: string[];
  christmasDisabled?: string[];
};

export type CardCosmeticShop = {
  balance: number;
  invocationBack?: string | null;
  items: ({
    id: string;
    kind: CardCosmeticKind;
    price: number;
    regularPrice?: number;
    saleEndsAt?: string;
  } & CardCosmeticCopies)[];
};
