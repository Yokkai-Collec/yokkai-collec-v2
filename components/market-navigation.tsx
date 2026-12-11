"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";

export type MarketSection =
  "auctions" | "requests" | "myAuctions" | "myRequests";
export function MarketSections() {
  const t = useTranslations("marketRequests");
  const requests = usePathname()?.includes("requests") ?? false;
  return (
    <nav className="yk-market-modes" aria-label={t("marketSections")}>
      {(
        [
          [false, "/market?view=browse", "auctionMarket", "auctionDescription"],
          [true, "/market/requests", "requestMarket", "requestDescription"]
        ] as const
      ).map(([isRequest, href, title, description]) => (
        <Link
          key={href}
          href={href}
          aria-current={requests === isRequest ? "page" : undefined}
        >
          <strong>{t(title)}</strong>
          <span>{t(description)}</span>
        </Link>
      ))}
    </nav>
  );
}
export function MarketNavigation({ active }: { active: MarketSection }) {
  const t = useTranslations("marketRequests"),
    market = useTranslations("market");
  const requests = active === "requests" || active === "myRequests";
  const tabs = requests
    ? ([
        ["requests", "/market/requests", t("open")],
        ["myRequests", "/market/requests?view=mine", t("mine")]
      ] as const)
    : ([
        ["auctions", "/market?view=browse", t("openAuctions")],
        ["myAuctions", "/market?view=mine", market("labelMyAuctions")]
      ] as const);
  return (
    <nav
      className="yk-market-navigation"
      aria-label={t(requests ? "requestMarket" : "auctionMarket")}
    >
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
