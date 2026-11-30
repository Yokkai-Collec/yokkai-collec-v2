"use client";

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
