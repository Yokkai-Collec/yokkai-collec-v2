"use client";
import Link from "next/link";
import { useTranslations, useFormatter } from "next-intl";
import { MemberStar } from "@/components/loyalty";
import { Avatar, StatusPill } from "@/components/ui";
import type { AuctionPresentation } from "@/components/community-views";

export default function AuctionBidHistory({
  auction
}: {
  auction: AuctionPresentation;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const formatKaras = (amount: number) => format.number(amount) + " Karas";
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return (
    <section
      className="yk-auction-history"
      aria-label={t("profileUi.bidHistory")}
    >
      <h2 className="yk-section-title">
        {t("profileUi.bidHistory")}{" "}
        {auction.history?.length ? ` (${auction.history.length})` : ""}
      </h2>
      {auction.history?.length ? (
        <ol
          className="yk-auction-history-list mt-4"
          tabIndex={0}
          aria-label={t("profileUi.bidHistory")}
        >
          {auction.history.map((h, i) => (
            <li
              key={h.id}
              className={i === 0 ? "yk-history-leading" : undefined}
            >
              <Avatar
                name={h.name}
                image={h.avatarUrl ?? undefined}
                size={28}
              />
              <div className="yk-bid-info min-w-0 flex-1 text-sm">
                <div className="yk-bid-header">
                  <div className="yk-bid-player">
                    {h.mine ? (
                      <strong>{t("profileUi.you")}</strong>
                    ) : !h.name ||
                      h.name === "Joueur supprimé" ||
                      h.name === "Deleted player" ? (
                      <strong>{t("profileUi.deletedPlayer")}</strong>
                    ) : (
                      <Link
                        href={`/profile/${encodeURIComponent(h.name)}`}
                        className="font-semibold hover:text-accent-gold"
                      >
                        {h.name}
                      </Link>
                    )}
                    {h.proMonths != null && (
                      <MemberStar
                        name={h.name}
                        badgeMonth={h.proBadgeMonth}
                        badgeOverride={h.proBadgeOverride === true}
                        streak={h.proStreak ?? 0}
                        age={h.proMonths}
                      />
                    )}
                  </div>
                  {i === 0 && (
                    <StatusPill tone="success">
                      {auction.finished
                        ? t("profileUi.winner")
                        : t("profileUi.leading")}
                    </StatusPill>
                  )}
                </div>
                <div className="yk-bid-details">
                  <span className="text-karas tabular-nums">
                    {formatKaras(h.amount)}
                  </span>
                  <time
                    dateTime={h.createdAt}
                    className="text-ink-3 tabular-nums"
                  >
                    {h.createdAt
                      ? format.dateTime(new Date(h.createdAt), {
                          hour: "2-digit",
                          minute: "2-digit",
                          timeZone
                        })
                      : h.time}
                  </time>
                </div>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-4 text-sm text-ink-3">
          {t("profileUi.noBidsStartingPrice", {
            amount: formatKaras(auction.amount)
          })}
        </p>
      )}
    </section>
  );
}
