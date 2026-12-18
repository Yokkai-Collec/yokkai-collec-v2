"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { CollectedCard } from "@/lib/data/cards";
import { cardCosmeticFinish, cosmeticNameId } from "@/lib/ui/card-cosmetics";

export function TradeCardEffects({
  cosmetics
}: Pick<CollectedCard, "cosmetics">) {
  const t = useTranslations("cosmeticShop");
  return Object.values(cosmetics ?? {}).map(id => {
    const nameKey = `items.${cosmeticNameId(id)}`;
    if (!t.has(nameKey)) return null;
    const name = t(nameKey);
    const finish = cardCosmeticFinish(id);
    return (
      <small key={id} className="yk-trade-card-effect">
        {finish
          ? t("cosmeticWithColor", { name, color: t(`colors.${finish.color}`) })
          : name}
      </small>
    );
  });
}

// Use copy IDs on both sides: the catalogue ID alone would check the viewer's
// entitlement even for a card being requested from somebody else.
export function MasterWarning(
  props:
    | {
        offer: Pick<
          import("@/lib/data/trades").TradeOffer,
          "requestedCards" | "offeredCards"
        >;
      }
    | {
        cards: Pick<CollectedCard, "instanceId" | "masterCard">[];
        action?: "trade" | "auction" | "sale";
      }
) {
  const action = "offer" in props ? "trade" : props.action;
  const cards =
    "offer" in props
      ? [...props.offer.requestedCards, ...props.offer.offeredCards]
      : props.cards;
  const t = useTranslations("socialUi");
  const keys = cards
    .map(card => card.instanceId)
    .filter(id => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id))
    .sort()
    .join(",");
  const [active, setActive] = useState("");
  useEffect(() => {
    if (!keys) return;
    let disposed = false;
    const stop: Array<() => void> = [];
    const diamonds = new Set<string>();
    void import("@/lib/data/card-prestige")
      .then(({ subscribeCardPrestige }) => {
        if (disposed) return;
        for (const id of keys.split(",")) {
          stop.push(
            subscribeCardPrestige("i:" + id, (visible, frame) => {
              if (visible && frame === "solstice") diamonds.add(id);
              else diamonds.delete(id);
              setActive(diamonds.size ? keys : "");
            })
          );
        }
      })
      .catch(() => {});
    return () => {
      disposed = true;
      stop.forEach(unsubscribe => unsubscribe());
    };
  }, [keys]);
  if (
    !cards.some(card => card.masterCard?.frame === "solstice") &&
    (!keys || active !== keys)
  )
    return null;
  return (
    <p className="yk-master-trade-warning" role="alert">
      {action === "auction"
        ? t("diamondAuctionNotice")
        : action === "sale"
          ? t("diamondSaleNotice")
          : t("diamondTradeNotice")}
    </p>
  );
}
