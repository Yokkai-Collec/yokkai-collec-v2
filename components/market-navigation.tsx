"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { getMarketCounts, type MarketCounts } from "@/lib/data/market-requests";
import { startMarketPolling } from "@/lib/ui/visible-polling";

export type MarketSection =
  "auctions" | "requests" | "myAuctions" | "myRequests";
export function MarketNavigation({ active }: { active: MarketSection }) {
  const t = useTranslations("marketRequests");
  const format = useFormatter();
  const requests = active === "requests" || active === "myRequests";
  const [counts, setCounts] = useState<MarketCounts>();
  useEffect(() => {
    let active = true;
    const stop = startMarketPolling(async () => {
      await getMarketCounts().then(
        value => {
          if (active) setCounts(value);
        },
        () => {}
      );
    }, 30000);
    return () => {
      active = false;
      stop();
    };
  }, []);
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
          title={t(description)}
          aria-current={requests === isRequest ? "page" : undefined}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {isRequest ? (
              <path d="M8 3h8v4H8zM8 5H5v16h14V5h-3M8 12h8M8 16h5" />
            ) : (
              <path d="m14 3 7 7-3 3-7-7zM11 6l-4 4 7 7 4-4M11 14l-7 7M3 21h7" />
            )}
          </svg>
          <strong>{t(title)}</strong>
          <span className="yk-market-mode-count">
            {counts
              ? format.number(counts[isRequest ? "requests" : "auctions"])
              : "—"}
          </span>
        </Link>
      ))}
    </nav>
  );
}
export function MarketPersonalFilter({ active }: { active: MarketSection }) {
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
      className="yk-market-personal-filter"
      aria-label={t(requests ? "requestMarket" : "auctionMarket")}
    >
      {tabs.map(([key, href, label]) => (
        <Link
          key={key}
          href={href}
          className="yk-filter-option"
          aria-current={active === key ? "page" : undefined}
        >
          <span className="yk-filter-check" />
          <span>{label}</span>
        </Link>
      ))}
    </nav>
  );
}
