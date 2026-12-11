"use client";
import { useTranslations } from "next-intl";
import { MarketSections } from "@/components/market-navigation";
export function MarketHeading() {
  const t = useTranslations("market");
  const requests = useTranslations("marketRequests");
  return (
    <div>
      <p className="eyebrow">{requests("marketOverline")}</p>
      <h1 className="yk-title mt-3">{t("title")}</h1>
      <MarketSections />
    </div>
  );
}
