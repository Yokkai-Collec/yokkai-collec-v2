import { useTranslations } from "next-intl";
import { collectionGroupKey } from "@/lib/ui/collection-groups";
import type { OwnedTradeVariant } from "@/lib/ui/trade-ownership";

export function TradeOwnedLabel({
  card,
  ownedVariants
}: {
  card: OwnedTradeVariant;
  ownedVariants: ReadonlyMap<string, number>;
}) {
  const t = useTranslations("tradeDesign");
  const count = ownedVariants.get(collectionGroupKey(card));
  return count ? (
    <small className="yk-trade-owned-label">
      {t("alreadyOwned", { count })}
    </small>
  ) : null;
}
