"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui";
import {
  CARD_COSMETIC_DISPLAY,
  CARD_COSMETIC_COLOR_ORDER,
  canEquipCardCosmetic,
  cardCosmeticEligibility,
  cardCosmeticFinish,
  cosmeticLabelRarity,
  cosmeticNameId,
  cosmeticOfferAnchor,
  type CardCosmeticColorFamily,
  type CardCosmeticInventory,
  type PerCardCosmeticKind,
  type CardCosmeticShop
} from "@/lib/ui/card-cosmetics";
import { createClient } from "@/utils/supabase/client";
import { publishPlayerSnapshotInvalidation } from "@/lib/data/player-state";
import type { Rarity } from "@/lib/data/cards";

type Feedback = "saved" | "copiesExhausted" | "equipFailed" | "tradeCardHeld";
type Choice = { kind: PerCardCosmeticKind; id: string | null };
type Variant = {
  id: string;
  cosmetic: (typeof CARD_COSMETIC_DISPLAY)[string] & {
    kind: PerCardCosmeticKind;
  };
  color?: string;
};
const HIDDEN_CUSTOMIZATION_EFFECTS = new Set([
  "prism_sweep",
  "ember_aura",
  "showcase_velvet",
  "showcase_mist"
]);

export function CardCustomizer({
  instanceId,
  inventory,
  offers,
  rarity,
  isEvolved,
  equippedFilterId,
  busy,
  onBusyChange,
  onViewEquipped,
  onInventory,
  onPreview
}: {
  instanceId: string;
  inventory: CardCosmeticInventory | null;
  offers: CardCosmeticShop["items"];
  rarity: Rarity;
  isEvolved: boolean;
  equippedFilterId?: string;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onViewEquipped: (id: string) => void;
  onInventory: (inventory: CardCosmeticInventory) => void;
  onPreview: (choice: Choice | undefined) => void;
}) {
  const t = useTranslations("cosmeticShop");
  const [finishes, setFinishes] = useState<
    Partial<Record<CardCosmeticColorFamily, string>>
  >({});
  const copies = inventory?.copies;
  const equipped = inventory?.equipped[instanceId];
  const [draft, setDraft] = useState<Choice>();
  const [feedback, setFeedback] = useState<Feedback>();
  const saving = useRef(false);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.closest("dialog")?.scrollTo(0, 0);
    panel.current?.focus({ preventScroll: true });
  }, []);
  const filteredKind = equippedFilterId
    ? (Object.entries(equipped ?? {}).find(
        ([, id]) => id === equippedFilterId
      )?.[0] as PerCardCosmeticKind | undefined)
    : undefined;
  const equippedKind =
    filteredKind ??
    (equipped?.animation
      ? "animation"
      : equipped?.filter
        ? "filter"
        : undefined);
  const kind = draft?.kind ?? equippedKind ?? "animation";
  const current = equipped?.[kind] ?? null;
  const removableKind = current ? kind : equippedKind;
  const chosen = draft ? draft.id : current;
  const selectedCopies = chosen ? (copies?.[chosen]?.available ?? 0) : 0;
  const allCopiesEquipped = Boolean(
    chosen && copies?.[chosen]?.quantity && selectedCopies === 0
  );
  const changed = chosen !== current;
  const eligible = canEquipCardCosmetic(chosen, rarity, isEvolved);
  const canApply =
    Boolean(copies) &&
    changed &&
    eligible &&
    (chosen === null || selectedCopies > 0);
  const onSale = new Set(offers.map(offer => offer.id));
  const toShop =
    changed && chosen && eligible && onSale.has(chosen) && selectedCopies === 0
      ? `/shop?cosmetic=${encodeURIComponent(chosen)}#${cosmeticOfferAnchor(chosen)}`
      : undefined;
  const products = Object.entries(CARD_COSMETIC_DISPLAY)
    .filter(
      ([id, cosmetic]) =>
        !HIDDEN_CUSTOMIZATION_EFFECTS.has(id) &&
        canEquipCardCosmetic(id, rarity, isEvolved) &&
        ((cosmetic.kind === "animation" && (copies?.[id] || onSale.has(id))) ||
          (cosmetic.kind === "filter" && copies?.[id])) &&
        t.has(`items.${cosmeticNameId(id)}`)
    )
    .sort(
      ([a], [b]) => Number(Boolean(copies?.[b])) - Number(Boolean(copies?.[a]))
    );
  const groups = new Map<
    string,
    { family?: CardCosmeticColorFamily; variants: Variant[] }
  >();
  for (const [id, cosmetic] of products) {
    const kind = cosmetic.kind;
    if (kind === "back") continue;
    const finish = cardCosmeticFinish(id);
    const family = finish?.family;
    const key = family ?? cosmetic.effectId ?? id;
    const variant = {
      id,
      cosmetic: { ...cosmetic, kind },
      color: finish?.color
    };
    const group = groups.get(key);
    if (group) group.variants.push(variant);
    else groups.set(key, { family, variants: [variant] });
  }
  const tiles = Array.from(groups).sort(
    ([, a], [, b]) => Number(Boolean(b.family)) - Number(Boolean(a.family))
  );

  function choose(kind: PerCardCosmeticKind, id: string | null) {
    const choice = { kind, id };
    setDraft(choice);
    onPreview(choice);
    setFeedback(undefined);
  }

  async function save({ kind, id }: Choice) {
    if (busy || saving.current) return;
    saving.current = true;
    onBusyChange(true);
    setFeedback(undefined);
    try {
      const db = createClient();
      const { data, error } = await db.rpc("set_card_cosmetic", {
        p_card_id: instanceId,
        p_kind: kind,
        p_cosmetic_id: id
      });
      if (!error && data) {
        onInventory(data as CardCosmeticInventory);
        publishPlayerSnapshotInvalidation(["collection"]);
        setDraft(undefined);
        onPreview(undefined);
        setFeedback("saved");
      } else if (error?.message === "COSMETIC_COPIES_EXHAUSTED") {
        setFeedback("copiesExhausted");
        const fresh = await db.rpc("get_my_card_cosmetics");
        if (!fresh.error && fresh.data) {
          onInventory(fresh.data as CardCosmeticInventory);
        }
      } else if (error?.message === "TRADE_CARD_FROZEN") {
        setFeedback("tradeCardHeld");
      } else {
        setFeedback("equipFailed");
      }
    } catch {
      setFeedback("equipFailed");
    } finally {
      saving.current = false;
      onBusyChange(false);
    }
  }

  return (
    <section
      ref={panel}
      tabIndex={-1}
      className="yk-customize-panel"
      aria-label={t("customize")}
      aria-busy={busy}
    >
      {copies ? (
        <div className="yk-customize-content">
          <Button
            variant="danger"
            className="yk-customize-default"
            aria-pressed={!removableKind && chosen === null}
            disabled={busy || (!removableKind && !changed)}
            onClick={() => {
              if (removableKind) void save({ kind: removableKind, id: null });
              else choose(kind, null);
            }}
          >
            {t("defaultLook")}
          </Button>
          <div className="yk-customize-options">
            {tiles.map(([key, { family, variants }]) => {
              const equippedVariant = variants.find(
                item => item.id === equipped?.[item.cosmetic.kind]
              );
              const variant =
                (!draft ? equippedVariant : undefined) ??
                variants.find(item => item.id === draft?.id) ??
                variants.find(
                  item => item.id === (family && finishes[family])
                ) ??
                equippedVariant ??
                variants.find(item => copies[item.id]?.available > 0) ??
                variants.find(item => onSale.has(item.id)) ??
                variants[0];
              const { id, cosmetic, color } = variant;
              const applied = id === equipped?.[cosmetic.kind];
              const stock = copies[id];
              const active = draft ? chosen === id : applied;
              const effectId = cosmeticNameId(id);
              const name = family
                ? t(`families.${family}`)
                : t(`items.${effectId}`);
              const labelRarity =
                family === "halo" ? rarity : cosmeticLabelRarity(id);
              const label = labelRarity
                ? t("cosmeticWithRarity", { name, rarity: labelRarity })
                : name;
              const attributes = {
                "data-cosmetic": cosmetic.effectId ?? id,
                "data-scene": cosmetic.showcaseScene,
                "data-treatment": family,
                "data-color": color
              };
              const status = applied
                ? t("equippedOnCard")
                : !stock
                  ? t("notOwned")
                  : t("availableCopies", { count: stock.available });
              const tile = (
                <>
                  <span className="yk-customize-thumb" aria-hidden="true">
                    {cosmetic.showcaseScene === "love" && (
                      <>
                        <span className="yk-love-heart" />
                        <span className="yk-love-heart" />
                        <span className="yk-love-heart" />
                      </>
                    )}
                    {cosmetic.showcaseScene === "sparkles" && (
                      <>
                        <span className="yk-sparkle-flare" />
                        <span className="yk-sparkle-flare" />
                        <span className="yk-sparkle-flare" />
                      </>
                    )}
                    {(family ||
                      effectId === "cracked_glass" ||
                      effectId === "burned_card" ||
                      effectId === "violet_dusk") && (
                      <span className="yk-customize-sample" />
                    )}
                  </span>
                  <strong>{label}</strong>
                </>
              );
              if (!family) {
                return (
                  <button
                    type="button"
                    key={key}
                    className="yk-customize-option yk-showcase-scene-choice"
                    {...attributes}
                    aria-pressed={active}
                    disabled={busy}
                    onClick={() => choose(cosmetic.kind, id)}
                  >
                    {tile}
                    <small>{status}</small>
                  </button>
                );
              }
              // The legacy and rarity-specific spectral halos share one swatch.
              const swatches = new Map<string, Variant>();
              for (const option of variants) {
                if (!option.color) continue;
                const existing = swatches.get(option.color);
                if (
                  !existing ||
                  option.id === id ||
                  (existing.id !== id &&
                    !copies[existing.id]?.available &&
                    copies[option.id]?.available)
                ) {
                  swatches.set(option.color, option);
                }
              }
              return (
                <div
                  key={key}
                  className="yk-customize-option yk-customize-color-group"
                  {...attributes}
                  data-selected={active || undefined}
                >
                  <button
                    className="yk-customize-color-preview"
                    type="button"
                    aria-pressed={active}
                    disabled={busy}
                    onClick={() => choose(cosmetic.kind, id)}
                  >
                    {tile}
                  </button>
                  <div
                    className="yk-customize-swatches"
                    role="group"
                    aria-label={t("chooseColor", { name: label })}
                  >
                    {[...swatches.values()]
                      .sort(
                        (a, b) =>
                          CARD_COSMETIC_COLOR_ORDER.indexOf(a.color ?? "") -
                          CARD_COSMETIC_COLOR_ORDER.indexOf(b.color ?? "")
                      )
                      .map(option => {
                        const colorLabel = t(`colors.${option.color}`);
                        return (
                          <button
                            type="button"
                            key={option.id}
                            className="yk-customize-swatch"
                            aria-label={colorLabel}
                            title={colorLabel}
                            data-color={option.color}
                            aria-pressed={option.id === id}
                            disabled={busy}
                            onClick={() => {
                              setFinishes(value => ({
                                ...value,
                                [family]: option.id
                              }));
                              choose(option.cosmetic.kind, option.id);
                            }}
                          >
                            <span aria-hidden="true" />
                          </button>
                        );
                      })}
                  </div>
                  <div
                    className="yk-customize-palette-caption"
                    aria-live="polite"
                  >
                    <span>{t(`colors.${color}`)}</span>
                    <small>{status}</small>
                  </div>
                </div>
              );
            })}
          </div>
          {products.length === 0 && (
            <Link className="yk-customize-shop-link" href="/shop">
              {t("findCosmetics")}
            </Link>
          )}
        </div>
      ) : (
        <p className="yk-customize-content" role="alert">
          {t("inventoryUnavailable")}
        </p>
      )}
      <div className="yk-customize-actions">
        <p className="yk-customize-feedback" aria-live="polite">
          {feedback
            ? t(feedback)
            : changed && chosen && !eligible
              ? t(cardCosmeticEligibility(chosen))
              : changed && chosen && !copies?.[chosen]
                ? t("notOwned")
                : changed && chosen && selectedCopies === 0
                  ? t("copiesExhausted")
                  : changed
                    ? t("previewOnly")
                    : null}
        </p>
        {!removableKind && changed && allCopiesEquipped && chosen && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => onViewEquipped(chosen)}
          >
            {t("viewEquippedCards")}
          </Button>
        )}
        {toShop ? (
          <Link className="yk-button yk-button-primary" href={toShop}>
            {t("buyInShop")}
          </Link>
        ) : (
          <Button
            onClick={() => {
              if (canApply) void save({ kind, id: chosen });
            }}
            disabled={!canApply || busy}
          >
            {t(busy ? "applyingCosmetic" : "applyCosmetic")}
          </Button>
        )}
      </div>
    </section>
  );
}
