import { useState, type CSSProperties } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { useMysteryHistory } from "@/components/mystery-auction-history";
import { CardShell } from "@/components/card-shell";
import { YokaiCard } from "@/components/yokai-card";
import { SpecialFrame } from "@/components/mystery-edition";
import { Icon } from "./art";
import { Gold, useHistoryColumns } from "./ui";

export function History() {
  const event = useTranslations("mysteryAuction");
  const t = useTranslations("mysteryV2");
  const fmt = useFormatter();
  const columns = useHistoryColumns();
  const [rows, setRows] = useState(1);
  const { page, pending, failed, loadMore } = useMysteryHistory();
  const limit = rows * columns;
  const items = page?.items ?? [];
  async function more() {
    if (failed || (limit + columns > items.length && page?.nextBefore)) {
      if (!(await loadMore())) return;
    }
    if (!failed) setRows(r => r + 1);
  }
  return (
    <section
      className="mv-wins mv-box"
      aria-labelledby="mystery-history-title"
      aria-busy={pending}
    >
      <div className="mv-row">
        <h2 id="mystery-history-title">
          <Icon name="history" size={21} />
          {event("historyTitle")}
        </h2>
      </div>
      <p>{event("historyDescription")}</p>
      <ul
        className="mv-win-grid"
        style={{ "--mv-columns": columns } as CSSProperties}
      >
        {items.slice(0, limit).map(item => {
          const date = fmt.dateTime(
            new Date(item.editionAt ?? item.day + "T12:00:00Z"),
            {
              day: "numeric",
              month: "short",
              ...(item.editionAt
                ? ({ hour: "2-digit", minute: "2-digit" } as const)
                : {}),
              timeZone: "Europe/Paris"
            }
          );
          return (
            <li key={item.id}>
              <Link
                href={"/market/" + item.id}
                className="mv-win"
                aria-label={event("historyResult", {
                  name: item.card.name,
                  date
                })}
              >
                <CardShell>
                  <YokaiCard {...item.card} />
                  {item.special && <SpecialFrame />}
                </CardShell>
                {item.amount != null && (
                  <span className="mv-win-bid">
                    <Gold amount={item.amount} />
                  </span>
                )}
                <time dateTime={item.editionAt ?? item.day}>
                  {date}
                  <Icon name="right" size={14} />
                </time>
              </Link>
            </li>
          );
        })}
      </ul>
      {(failed || pending || !items.length) && (
        <p role="status">
          {event(
            failed
              ? "historyError"
              : pending
                ? "historyLoading"
                : "historyEmpty"
          )}
        </p>
      )}
      <div className="mv-win-actions">
        {(failed || limit < items.length || page?.nextBefore) && (
          <button
            disabled={pending}
            className="mv-outline mv-win-more"
            onClick={() => void more()}
          >
            {failed ? event("historyRetry") : t("moreCards")}
            <Icon name="down" />
          </button>
        )}
        {rows > 1 && (
          <button
            className="mv-outline mv-win-collapse"
            disabled={pending}
            onClick={() => setRows(1)}
          >
            {t("collapseWins")}
          </button>
        )}
      </div>
    </section>
  );
}
