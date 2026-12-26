import { useEffect, useState, type CSSProperties } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { useMysteryHistory } from "@/components/mystery-auction-history";
import { CardShell } from "@/components/card-shell";
import { YokaiCard } from "@/components/yokai-card";
import { Icon } from "./art";
import { getAuction, type MysteryHistoryPage } from "@/lib/data/market";
import { ChoiceCards } from "./choice";
import { Dialog, useHistoryColumns } from "./ui";
import { WinningBid } from "./winning-bid";

type Result = MysteryHistoryPage["items"][number];

function ResultDialog({ item, close }: { item: Result; close: () => void }) {
  const event = useTranslations("mysteryAuction");
  const t = useTranslations("mysteryV2");
  const fmt = useFormatter();
  const [detail, setDetail] = useState<Awaited<
    ReturnType<typeof getAuction>
  > | null>();
  useEffect(() => {
    let active = true;
    // Keep the history request compact. Load the pair only when inspecting its result.
    void getAuction(item.id).then(
      result => {
        if (active) setDetail(result);
      },
      () => {
        if (active) setDetail(null);
      }
    );
    return () => {
      active = false;
    };
  }, [item.id]);
  const round = detail?.mysteryV2;
  const date = fmt.dateTime(
    new Date(detail?.endsAt ?? item.editionAt ?? item.day + "T12:00:00Z"),
    {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Paris"
    }
  );
  return (
    <Dialog title={event("resultTitle")} close={close}>
      <div className="mv-win-detail">
        {detail === undefined ? (
          <p role="status">{event("historyLoading")}</p>
        ) : round?.options && round.deadline && round.chosen != null ? (
          <ChoiceCards
            id={item.id}
            options={round.options}
            mine={false}
            chosen={round.chosen}
            deadline={round.deadline}
            clockOffset={round.clockOffset}
            special={round.rates.special}
          />
        ) : (
          <div className="mv-win-card">
            <YokaiCard {...item.card} imageLoading="eager" />
          </div>
        )}
        <strong>{item.card.name}</strong>
        <p>
          {round && t(round.edition) + " · "}
          {date}
        </p>
        {round?.automatic && <p>{t("autoKept", { card: item.card.name })}</p>}
        <WinningBid winner={item.winner} amount={item.amount} />
      </div>
      <Link href={"/market/" + item.id} className="mv-outline" onClick={close}>
        {event("viewResult")} <Icon name="right" size={15} />
      </Link>
    </Dialog>
  );
}

export function History() {
  const event = useTranslations("mysteryAuction");
  const t = useTranslations("mysteryV2");
  const fmt = useFormatter();
  const columns = useHistoryColumns();
  const [selected, select] = useState<Result>();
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
        id="mv-win-grid"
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
            <li key={item.id} className="mv-win">
              <Link
                href={"/market/" + item.id}
                className="mv-win-open"
                prefetch={false}
                aria-haspopup="dialog"
                onClick={e => {
                  if (
                    e.metaKey ||
                    e.ctrlKey ||
                    e.altKey ||
                    e.shiftKey ||
                    e.button !== 0
                  )
                    return;
                  e.preventDefault();
                  select(item);
                }}
                aria-label={event("historyResult", {
                  name: item.special
                    ? item.card.name + " · " + t("specialGoal")
                    : item.card.name,
                  date
                })}
              >
                <CardShell>
                  <YokaiCard {...item.card} />
                </CardShell>
              </Link>
              <WinningBid winner={item.winner} amount={item.amount} />
              <time dateTime={item.editionAt ?? item.day}>
                {date}
                <Icon name="right" size={14} />
              </time>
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
            aria-controls="mv-win-grid"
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
            aria-controls="mv-win-grid"
            onClick={e => {
              setRows(1);
              e.currentTarget
                .closest("section")
                ?.scrollIntoView({ block: "start" });
            }}
          >
            {t("collapseWins")}
          </button>
        )}
      </div>
      {selected && (
        <ResultDialog
          key={selected.id}
          item={selected}
          close={() => select(undefined)}
        />
      )}
    </section>
  );
}
