"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui";
import { FinishIcon } from "@/components/login-finish";
import {
  CARD_COSMETIC_DISPLAY,
  CARD_COSMETIC_COLOR_ORDER,
  canEquipCardCosmetic,
  cardCosmeticEligibility,
  cardCosmeticFinish,
  cosmeticLabelRarity,
  cosmeticNameId,
  cosmeticOfferAnchor,
  normalizeCardCosmetics,
  type CardCosmeticChanges,
  type CardCosmeticColorFamily,
  type CardCosmeticInventory,
  type CardCosmeticSlot,
  type PerCardCosmeticKind,
  type CardCosmeticShop
} from "@/lib/ui/card-cosmetics";
import { createClient } from "@/utils/supabase/client";
import { publishPlayerSnapshotInvalidation } from "@/lib/data/player-state";
import type { Rarity } from "@/lib/data/cards";

type Feedback = "saved" | "copiesExhausted" | "equipFailed" | "tradeCardHeld";
const slots = ["finish", "animation", "filter"] as const;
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
  christmasEdition,
  christmasEffectDisabled,
  christmasToggleTarget,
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
  christmasEdition?: boolean;
  christmasEffectDisabled?: boolean;
  christmasToggleTarget: HTMLDivElement | null;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onViewEquipped: (id: string) => void;
  onInventory: (inventory: CardCosmeticInventory) => void;
  onPreview: (changes: CardCosmeticChanges | undefined) => void;
}) {
  const t = useTranslations("cosmeticShop");
  const sectionId = useId();
  const [finishes, setFinishes] = useState<
    Partial<Record<CardCosmeticColorFamily, string>>
  >({});
  const copies = inventory?.copies;
  const equipped = normalizeCardCosmetics(inventory?.equipped[instanceId]);
  const [draft, setDraft] = useState<CardCosmeticChanges>();
  const [feedback, setFeedback] = useState<Feedback>();
  const saving = useRef(false);
  const panel = useRef<HTMLElement>(null);
  useEffect(() => {
    panel.current?.closest("dialog")?.scrollTo(0, 0);
    panel.current?.focus({ preventScroll: true });
  }, []);
  const selectedFor = (slot: CardCosmeticSlot) =>
    draft?.[slot] === undefined ? equipped?.[slot] : draft[slot];
  const currentChristmas = christmasEffectDisabled ? "disabled" : "enabled";
  const selectedChristmas = draft?.christmas ?? currentChristmas;
  const changed =
    (christmasEdition && selectedChristmas !== currentChristmas) ||
    slots.some(
      slot =>
        draft?.[slot] !== undefined &&
        draft[slot] !== (equipped?.[slot] ?? null)
    );
  const hasEquipped =
    (christmasEdition && christmasEffectDisabled) ||
    slots.some(slot => equipped?.[slot]);
  const blocked = slots
    .map(slot =>
      draft?.[slot] !== equipped?.[slot] ? draft?.[slot] : undefined
    )
    .find(id =>
      Boolean(
        id &&
        (!canEquipCardCosmetic(id, rarity, isEvolved) ||
          !copies?.[id]?.available)
      )
    );
  const allCopiesEquipped = Boolean(
    blocked && copies?.[blocked]?.quantity && copies[blocked].available === 0
  );
  const eligible = canEquipCardCosmetic(blocked ?? null, rarity, isEvolved);
  const canApply = Boolean(copies) && changed && !blocked;
  const onSale = new Set(offers.map(offer => offer.id));
  const toShop =
    blocked && eligible && onSale.has(blocked)
      ? `/shop?cosmetic=${encodeURIComponent(blocked)}#${cosmeticOfferAnchor(blocked)}`
      : undefined;
  const products = Object.entries(CARD_COSMETIC_DISPLAY)
    .filter(([id, cosmetic]) => {
      const stock = copies?.[id];
      const ownsOrCanBrowse =
        cosmetic.showcaseScene === "christmas"
          ? Boolean(stock?.quantity)
          : Boolean(stock || onSale.has(id));
      return (
        !HIDDEN_CUSTOMIZATION_EFFECTS.has(id) &&
        canEquipCardCosmetic(id, rarity, isEvolved) &&
        ((cosmetic.kind === "animation" && ownsOrCanBrowse) ||
          (cosmetic.kind === "filter" && stock)) &&
        t.has(`items.${cosmeticNameId(id)}`)
      );
    })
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
  const tiles = Array.from(groups);
  const sections = [
    { title: "finishSection", tiles: tiles.filter(([, tile]) => tile.family) },
    { title: "effectSection", tiles: tiles.filter(([, tile]) => !tile.family) }
  ].filter(section => section.tiles.length > 0);

  function choose(slot: CardCosmeticSlot, id: string | null) {
    const changes = { ...draft, [slot]: id };
    if (id && slot === "animation") changes.filter = null;
    if (id && slot === "filter") changes.animation = null;
    setDraft(changes);
    onPreview(changes);
    setFeedback(undefined);
  }

  async function save(changes: CardCosmeticChanges) {
    if (busy || saving.current) return;
    saving.current = true;
    onBusyChange(true);
    setFeedback(undefined);
    try {
      const db = createClient();
      const { data, error } = await db.rpc("set_card_cosmetic_loadout", {
        p_card_id: instanceId,
        p_changes: changes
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

  function renderOption(
    [key, { family, variants }]: (typeof tiles)[number],
    stockById: CardCosmeticInventory["copies"]
  ) {
    const slot = family ? "finish" : variants[0].cosmetic.kind;
    const selected = selectedFor(slot);
    const equippedVariant = variants.find(item => item.id === equipped?.[slot]);
    const variant =
      variants.find(item => item.id === selected) ??
      variants.find(item => item.id === (family && finishes[family])) ??
      equippedVariant ??
      variants.find(item => stockById[item.id]?.available > 0) ??
      variants.find(item => onSale.has(item.id)) ??
      variants[0];
    const { id, cosmetic, color } = variant;
    const applied = id === equipped?.[slot];
    const stock = stockById[id];
    const active = selected === id;
    const effectId = cosmeticNameId(id);
    const name = family ? t(`families.${family}`) : t(`items.${effectId}`);
    const labelRarity = family === "halo" ? rarity : cosmeticLabelRarity(id);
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
        : stock.unlimited
          ? t("unlimitedLoginEffect")
          : t("availableCopies", { count: stock.available });
    const tile = (
      <>
        <span className="yk-customize-thumb" aria-hidden="true">
          {(id === "comet" || id === "prism") && <FinishIcon item={id} />}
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
            cosmetic.kind === "filter" ||
            effectId === "cracked_glass" ||
            effectId === "burned_card") && (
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
          onClick={() => choose(slot, active ? null : id)}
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
          !stockById[existing.id]?.available &&
          stockById[option.id]?.available)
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
          onClick={() => choose(slot, active ? null : id)}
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
                    choose(slot, option.id);
                  }}
                >
                  <span aria-hidden="true" />
                </button>
              );
            })}
        </div>
        <div className="yk-customize-palette-caption" aria-live="polite">
          <span>{t(`colors.${color}`)}</span>
          <small>{status}</small>
        </div>
      </div>
    );
  }

  return (
    <section
      ref={panel}
      tabIndex={-1}
      className="yk-customize-panel"
      aria-label={t("customize")}
      aria-busy={busy}
    >
      {copies &&
        christmasEdition &&
        christmasToggleTarget &&
        createPortal(
          <Button
            variant="secondary"
            role="switch"
            aria-checked={selectedChristmas === "enabled"}
            className="yk-customize-christmas-toggle"
            disabled={busy}
            onClick={() => {
              const changes: CardCosmeticChanges = {
                ...draft,
                christmas:
                  selectedChristmas === "enabled" ? "disabled" : "enabled"
              };
              setDraft(changes);
              onPreview(changes);
              setFeedback(undefined);
            }}
          >
            <span>{t("builtInChristmasEffect")}</span>
            <span
              className="yk-customize-christmas-switch"
              aria-hidden="true"
            />
          </Button>,
          christmasToggleTarget
        )}
      {copies ? (
        <div className="yk-customize-content">
          <Button
            variant="danger"
            className="yk-customize-default"
            aria-pressed={!hasEquipped && !changed}
            disabled={busy || (!hasEquipped && !changed)}
            onClick={() => {
              if (hasEquipped) {
                void save({
                  finish: null,
                  animation: null,
                  filter: null,
                  ...(christmasEdition ? { christmas: "enabled" } : {})
                });
              } else {
                setDraft(undefined);
                onPreview(undefined);
                setFeedback(undefined);
              }
            }}
          >
            {t("defaultLook")}
          </Button>
          {sections.map(section => (
            <section
              key={section.title}
              className="yk-customize-section"
              aria-labelledby={sectionId + section.title}
            >
              <h3 id={sectionId + section.title}>{t(section.title)}</h3>
              <div className="yk-customize-options">
                {section.tiles.map(tile => renderOption(tile, copies))}
              </div>
            </section>
          ))}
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
            : blocked && !eligible
              ? t(cardCosmeticEligibility(blocked))
              : blocked && !copies?.[blocked]
                ? t("notOwned")
                : blocked
                  ? t("copiesExhausted")
                  : copies && sections.length === 2
                    ? t("combineEffectsHint")
                    : null}
        </p>
        {allCopiesEquipped && blocked && (
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => onViewEquipped(blocked)}
          >
            {t("viewEquippedCards")}
          </Button>
        )}
        {toShop ? (
          <Link
            className="yk-button yk-button-primary yk-customize-primary"
            href={toShop}
          >
            {t("buyInShop")}
          </Link>
        ) : (
          <Button
            className="yk-customize-primary"
            onClick={() => {
              if (canApply && draft) void save(draft);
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
