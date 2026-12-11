"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

export type MarketSection =
  "auctions" | "requests" | "myAuctions" | "myRequests";
export function MarketNavigation({ active }: { active: MarketSection }) {
  const t = useTranslations("marketRequests"),
    market = useTranslations("market");
  const tabs = [
    ["auctions", "/market?view=browse", t("auctions")],
    ["requests", "/market/requests", t("title")],
    ["myAuctions", "/market?view=mine", market("labelMyAuctions")],
    ["myRequests", "/market/requests?view=mine", t("mine")]
  ] as const;
  return (
    <nav className="yk-market-navigation" aria-label={market("title")}>
      {tabs.map(([key, href, label]) => (
        <Link
          key={key}
          href={href}
          className="yk-market-section"
          aria-current={active === key ? "page" : undefined}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
