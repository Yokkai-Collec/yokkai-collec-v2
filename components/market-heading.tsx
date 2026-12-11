"use client";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname } from "next/navigation";
export function MarketHeading() {
  const t = useTranslations("market");
  const requests = useTranslations("marketRequests");
  const pathname = usePathname();
  return (
    <div>
      <p className="eyebrow">{t("overline")}</p>
      <h1 className="yk-title mt-3">{t("title")}</h1>
      <nav className="my-5 flex flex-wrap gap-3" aria-label={t("title")}>
        <Link
          className="yk-button yk-button-secondary"
          href="/market"
          aria-current={pathname === "/market" ? "page" : undefined}
        >
          {requests("auctions")}
        </Link>
        <Link
          className="yk-button yk-button-secondary"
          href="/market/requests"
          aria-current={pathname === "/market/requests" ? "page" : undefined}
        >
          {requests("title")}
        </Link>
      </nav>
    </div>
  );
}
