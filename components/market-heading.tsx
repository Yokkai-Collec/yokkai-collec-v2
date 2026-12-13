"use client";
import { useTranslations } from "next-intl";
export function MarketHeading() {
  const t = useTranslations("market");
  const requests = useTranslations("marketRequests");
  return (
    <div>
      <p className="eyebrow">{requests("marketOverline")}</p>
      <h1 className="yk-title mt-3">{t("title")}</h1>
    </div>
  );
}
