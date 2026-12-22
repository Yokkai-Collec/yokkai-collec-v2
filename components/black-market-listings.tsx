"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { createClient } from "@/utils/supabase/client";
import { useMarketClock } from "@/lib/ui/market-clock";
import { useEffect, useMemo, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { MarketView, presentAuction } from "@/components/community-views";
import {
  EventBannerClockIcon,
  EventBannerCountdown
} from "@/components/event-banner";
import { CardShell } from "@/components/card-shell";
import { StyledPlayerAvatar } from "@/components/styled-player-avatar";
import { GRID_CARD_IMAGE_SIZES, YokaiCard } from "@/components/yokai-card";
import { Button, Karas, Modal, NotificationBellIcon } from "@/components/ui";
import type {
  BlackMarketActivity,
  BlackMarketEvent
} from "@/components/black-market";
import type { DealDraft } from "@/components/black-market-altar";
import type { Card } from "@/lib/data/cards";
import type { AuctionData } from "@/lib/data/market";
import {
  clearBlackMarketReturn,
  readBlackMarketReturn,
  rememberBlackMarketReturn
} from "@/lib/ui/market-return";

const DealPanel = dynamic(() => import("@/components/black-market-altar"));

const DealHistory = dynamic(() =>
  import("@/components/black-market-altar").then(module => module.History)
);
function MarketCountdown({
  end,
  initial,
  live
}: {
  end: string;
  initial?: number;
  live: boolean;
}) {
  const now = useMarketClock();
  return (
    <EventBannerCountdown end={end} now={live ? (now ?? initial) : initial} />
  );
}

function BidScope({
  personal,
  onChange,
  allLabel,
  personalLabel
}: {
  personal: boolean;
  onChange: (value: boolean) => void;
  allLabel: string;
  personalLabel: string;
}) {
  const t = useTranslations("blackMarket");
  return (
    <div
      className="yk-tabs yk-black-market-bid-scope"
      role="group"
      aria-label={t("bidScope")}
    >
      <button
        className="yk-tab"
        type="button"
        aria-pressed={!personal}
        onClick={() => onChange(false)}
      >
        {allLabel}
      </button>
      <button
        className="yk-tab"
        type="button"
        aria-pressed={personal}
        onClick={() => onChange(true)}
      >
        {personalLabel}
      </button>
    </div>
  );
}

type RecordSale = {
  id: string;
  name: string;
  amount: number;
  openingDay: string;
};
type EditionHistory = {
  record: RecordSale | null;
  editions: {
    openingDay: string;
    total: number;
    sold: number;
    record: RecordSale | null;
  }[];
  hasMore: boolean;
};

function EditionArchive() {
  const t = useTranslations("blackMarket");
  const format = useFormatter();
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<EditionHistory>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  async function loadPage() {
    if (loading) return;
    setLoading(true);
    setFailed(false);
    try {
      const { data, error } = await createClient().rpc(
        "get_black_market_history",
        {
          p_before: history?.editions.at(-1)?.openingDay ?? null
        }
      );
      if (error || !data) throw error;
      const page = data as EditionHistory;
      setHistory({
        ...page,
        editions: [...(history?.editions ?? []), ...page.editions]
      });
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }
  function date(day: string) {
    return (
      <time dateTime={day}>
        {format.dateTime(new Date(`${day}T12:00:00Z`), {
          dateStyle: "long",
          timeZone: "Europe/Paris"
        })}
      </time>
    );
  }
  function saleLink(sale: RecordSale) {
    return (
      <Link href={`/market/${sale.id}`} prefetch={false}>
        <strong>{sale.name}</strong>
        <Karas amount={sale.amount} />
      </Link>
    );
  }
  return (
    <>
      <Button
        variant="secondary"
        aria-haspopup="dialog"
        onClick={() => {
          setOpen(true);
          if (!history) void loadPage();
        }}
      >
        {t("history")}
      </Button>
      <Modal open={open} onClose={() => setOpen(false)} title={t("history")}>
        <div className="yk-black-market-archive">
          {history?.record && (
            <div className="yk-archive-record">
              <h3>{t("allTimeRecord")}</h3>
              {saleLink(history.record)}
              {date(history.record.openingDay)}
            </div>
          )}
          {history?.editions.map(edition => (
            <section key={edition.openingDay}>
              <h3>{date(edition.openingDay)}</h3>
              <div>
                <span>{t("soldCount", { count: edition.sold })}</span>
                <Karas amount={edition.total} />
              </div>
              {edition.record && (
                <>
                  <p>{t("editionRecord")}</p>
                  {saleLink(edition.record)}
                </>
              )}
            </section>
          ))}
          {history && !history.editions.length && <p>{t("emptyHistory")}</p>}
          {loading && <p role="status">{t("historyLoading")}</p>}
          {failed && <p role="alert">{t("activityUnavailable")}</p>}
          {!loading && (failed || history?.hasMore) && (
            <Button variant="secondary" onClick={() => void loadPage()}>
              {t(failed ? "historyRetry" : "olderEditions")}
            </Button>
          )}
        </div>
      </Modal>
    </>
  );
}

function LastEdition({
  edition,
  personal,
  onScopeChange,
  matchesCard
}: {
  edition: NonNullable<BlackMarketActivity["lastEdition"]>;
  personal: boolean;
  onScopeChange: (value: boolean) => void;
  matchesCard: (card: Card) => boolean;
}) {
  const t = useTranslations("blackMarket");
  const catalogue = useTranslations("catalogueUi");
  const profile = useTranslations("profileUi");
  const format = useFormatter();
  const lots = edition.lots.filter(lot =>
    personal ? lot.bidStatus === "won" : lot.sold
  );
  const matchingLots = lots.filter(lot => matchesCard(lot.card));
  const singleResult = lots.length === 1;
  const date = format.dateTime(new Date(`${edition.openingDay}T12:00:00Z`), {
    dateStyle: "long",
    timeZone: "Europe/Paris"
  });
  return (
    <section
      className="yk-black-market-results"
      aria-labelledby="black-market-results-title"
    >
      <header>
        <div>
          <h2 id="black-market-results-title">{t("editionResults")}</h2>
          <time dateTime={edition.openingDay}>{date}</time>
        </div>
        <BidScope
          personal={personal}
          onChange={onScopeChange}
          allLabel={t("soldLots")}
          personalLabel={t("myWonCards")}
        />
      </header>
      <div className="yk-edition-total">
        {edition.settling ? (
          <p role="status">{t("resultsSettling")}</p>
        ) : (
          <span>
            {t("totalSpent")}{" "}
            <Karas
              amount={edition.lots.reduce(
                (sum, lot) => sum + (lot.sold ? lot.amount : 0),
                0
              )}
            />
          </span>
        )}
        <EditionArchive key={String(edition.settling)} />
      </div>
      {!matchingLots.length && !edition.settling && (
        <p>
          {lots.length
            ? catalogue("noCardsMatchTheseFilters")
            : t(personal ? "noWonCards" : "noSoldLots")}
        </p>
      )}
      <span id="black-market-winner-label" className="sr-only">
        {t("winner")}
      </span>
      {!!matchingLots.length && (
        <ul
          className="yk-card-grid yk-market-list yk-black-market-result-grid"
          data-single={singleResult || undefined}
        >
          {matchingLots.map(lot => (
            <li
              key={lot.id}
              className="yk-market-tile"
              data-market-auction={lot.id}
            >
              <Link
                href={`/market/${lot.id}`}
                className="yk-black-market-result-link"
              >
                <CardShell interactive={false}>
                  <YokaiCard
                    {...lot.card}
                    animated={false}
                    imageSizes={GRID_CARD_IMAGE_SIZES}
                  />
                </CardShell>
              </Link>
              <div className="yk-market-tile-meta yk-black-market-result-meta">
                {singleResult && <h3>{lot.card.name}</h3>}
                {lot.winnerName ? (
                  <Link
                    href={`/profile/${encodeURIComponent(lot.winnerName)}`}
                    className="yk-market-seller yk-black-market-result-winner"
                    aria-describedby="black-market-winner-label"
                  >
                    <span aria-hidden="true">
                      <StyledPlayerAvatar
                        name={lot.winnerName}
                        image={lot.winnerAvatarUrl ?? undefined}
                        size={26}
                        cosmetics={
                          lot.winnerAvatarFrame
                            ? {
                                active: true,
                                style: { avatarFrame: lot.winnerAvatarFrame }
                              }
                            : undefined
                        }
                      />
                    </span>
                    <span>{lot.winnerName}</span>
                  </Link>
                ) : lot.winnerName === null ? (
                  <span className="yk-market-seller yk-black-market-result-winner">
                    {profile("deletedPlayer")}
                  </span>
                ) : null}
                <div
                  className="yk-market-tile-line yk-black-market-final-price"
                  data-large-price={lot.amount >= 1_000_000 || undefined}
                >
                  <span>{t("wonFor")}</span>
                  <Karas amount={lot.amount} className="yk-market-price" />
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type HelpTopic = "auctions" | "altar" | "results" | "preview";
function MarketHelp({
  topic,
  onClose
}: {
  topic: HelpTopic;
  onClose: () => void;
}) {
  const t = useTranslations("blackMarket");
  const title = {
    auctions: t("auctionTab"),
    altar: t("altar.title"),
    results: t("lastResults"),
    preview: t("nextEdition")
  };
  return (
    <Modal open onClose={onClose} title={title[topic]}>
      <div className="yk-black-market-rules">
        {topic === "altar" && (
          <>
            <p>{t("altar.rule")}</p>
            <p>{t("altar.pickRule")}</p>
            <p>{t("altar.protected")}</p>
            <p>{t("altar.shortOdds")}</p>
          </>
        )}
        {topic === "auctions" && (
          <>
            <p>{t("rules")}</p>
            <p>{t("leadingRule")}</p>
            <h3>{t("minimumRaise")}</h3>
            <p>{t("increments", { ssr: 500, lr: 1000 })}</p>
            <h3>{t("lastMinutes")}</h3>
            <p>{t("lateBids")}</p>
            <p className="yk-black-market-example">
              {t("example", { first: 2000, next: 3000 })}
            </p>
          </>
        )}
        {topic === "results" && <p>{t("resultsHelp")}</p>}
        {topic === "preview" && <p>{t("previewHelp")}</p>}
      </div>
    </Modal>
  );
}

export default function BlackMarketListings({
  editionId,
  onCompact,
  dealClosed,
  onHoldDeal,
  auctions,
  upcomingCards,
  open,
  now,
  viewerId,
  activity,
  activityFailed,
  onReminderChange,
  notice,
  deadline,
  upcoming
}: {
  editionId?: string;
  onCompact: (compact: boolean) => void;
  dealClosed: boolean;
  onHoldDeal: (hold: boolean, failed?: boolean) => void;
  auctions?: AuctionData[];
  upcomingCards?: BlackMarketEvent["upcomingCards"];
  open: boolean;
  now?: number;
  viewerId?: string;
  activity?: BlackMarketActivity;
  activityFailed: boolean;
  onReminderChange?: (id: string, enabled: boolean) => Promise<void>;
  notice?: string;
  deadline?: string;
  upcoming: boolean;
}) {
  const t = useTranslations("blackMarket");
  const catalogue = useTranslations("catalogueUi");
  const [saved] = useState(() => readBlackMarketReturn(viewerId, editionId));
  useEffect(() => {
    if (saved) clearBlackMarketReturn(saved);
  }, [saved]);
  const [section, setSection] = useState<"current" | "altar">("current");
  const [showHistory, setShowHistory] = useState(false);
  const [dealDraft, setDealDraft] = useState<DealDraft>();
  const [viewResults, setViewResults] = useState(!!saved?.last);
  const [myBids, setMyBids] = useState(!!saved?.personal && !saved.last);
  const [myWonCards, setMyWonCards] = useState(!!saved?.personal && saved.last);
  const [help, setHelp] = useState<HelpTopic>();
  const [pendingReminder, setPendingReminder] = useState<string>();
  const [reminderFailed, setReminderFailed] = useState(false);
  const lastEdition = activity?.lastEdition;
  const hasCurrentEdition = open || upcoming;
  const showAltar = open && section === "altar";
  const showLastEdition =
    !!lastEdition && !showAltar && (!hasCurrentEdition || viewResults);
  const showAuctions = open && !showLastEdition && !showAltar;
  const editionTab = showAltar ? "altar" : "current";
  const editionTabs = [
    { id: "current", label: t("auctionTab"), topic: "auctions" },
    { id: "altar", label: t("altar.title"), topic: "altar" }
  ] as const;
  const hasEditionTabs = open;
  useEffect(() => {
    onCompact(showAltar || (open && showLastEdition));
  }, [showAltar, showLastEdition, open, onCompact]);
  function helpButton(topic: HelpTopic, label: string) {
    return (
      <button
        type="button"
        className="yk-black-market-rules-button"
        aria-label={t("showRules", { section: label })}
        aria-haspopup="dialog"
        onClick={() => setHelp(topic)}
      >
        <svg
          aria-hidden="true"
          width="20"
          height="20"
          viewBox="0 0 24 24"
          fill="none"
        >
          <circle cx="12" cy="12" r="11" fill="currentColor" />
          <circle cx="12" cy="7.5" r="1.45" fill="var(--info-ink)" />
          <path
            d="M12 11.5v5"
            stroke="var(--info-ink)"
            strokeWidth="2.55"
            strokeLinecap="round"
          />
        </svg>
      </button>
    );
  }
  // Preserve tile references between feed changes. Deadline ticks only remove
  // expired lots. The per-lot clocks update independently of this grid.
  const previewTime = onReminderChange ? undefined : now;
  const tiles = useMemo(
    () =>
      showAuctions
        ? auctions?.map(auction =>
            presentAuction(auction, viewerId, previewTime)
          )
        : undefined,
    [showAuctions, auctions, viewerId, previewTime]
  );
  const active = tiles?.filter(
    tile =>
      !tile.finished &&
      (!tile.endsAt || now === undefined || Date.parse(tile.endsAt) > now)
  );
  const visibleAuctions = myBids
    ? active?.filter(
        auction => auction.status === "leading" || auction.status === "outbid"
      )
    : active;
  const previewCards =
    showLastEdition && lastEdition
      ? lastEdition.lots
          .filter(lot => (myWonCards ? lot.bidStatus === "won" : lot.sold))
          .map(lot => lot.card)
      : (upcomingCards ?? []);
  async function changeReminder(cardId: string, enabled: boolean) {
    if (!onReminderChange || pendingReminder) return;
    setPendingReminder(cardId);
    setReminderFailed(false);
    try {
      await onReminderChange(cardId, enabled);
    } catch {
      setReminderFailed(true);
    } finally {
      setPendingReminder(undefined);
    }
  }
  const editionSwitch = hasCurrentEdition && lastEdition && (
    <button
      type="button"
      className="yk-black-market-results-link"
      onClick={() => setViewResults(!showLastEdition)}
    >
      {showLastEdition ? (
        <span aria-hidden="true">←</span>
      ) : (
        <svg
          aria-hidden="true"
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 4v5h5M3 9a9 9 0 1 1 .6 7M12 7v5l3 2" />
        </svg>
      )}
      {t(
        showLastEdition
          ? upcoming
            ? "nextEdition"
            : "currentEdition"
          : "lastResults"
      )}
    </button>
  );
  function renderClosedCards(matchesCard: (card: Card) => boolean) {
    if (showLastEdition && lastEdition) {
      return (
        <>
          <div className="yk-black-market-results-nav">
            {editionSwitch}
            {helpButton("results", t("lastResults"))}
          </div>
          <LastEdition
            edition={lastEdition}
            personal={myWonCards}
            onScopeChange={setMyWonCards}
            matchesCard={matchesCard}
          />
        </>
      );
    }
    const matchingUpcoming = previewCards.filter(matchesCard);
    return (
      <section aria-labelledby="black-market-preview-title">
        <div className="yk-black-market-results-nav">
          <h2
            id="black-market-preview-title"
            className="yk-black-market-preview-title"
          >
            {t("upcomingCards")}
          </h2>
          {editionSwitch}
        </div>
        {reminderFailed && (
          <p role="alert" className="yk-black-market-section-notice">
            {t("reminderError")}
          </p>
        )}
        {matchingUpcoming.length ? (
          <ul className="yk-card-grid yk-market-list yk-black-market-compact-grid">
            {matchingUpcoming.map((card, index) => {
              const enabled =
                activity?.reminderCardIds.includes(card.id) ?? false;
              return (
                <li key={`${card.id}:${index}`} className="yk-market-tile">
                  <CardShell interactive={false}>
                    <YokaiCard
                      {...card}
                      animated={false}
                      className="yk-panini-missing-card"
                      imageSizes={GRID_CARD_IMAGE_SIZES}
                    />
                  </CardShell>
                  {onReminderChange && activity && (
                    <Button
                      variant={enabled ? "danger" : "secondary"}
                      className="yk-black-market-reminder"
                      aria-label={t("remindCard", { name: card.name })}
                      aria-pressed={enabled}
                      disabled={pendingReminder !== undefined}
                      onClick={() => void changeReminder(card.id, !enabled)}
                    >
                      <NotificationBellIcon size={16} filled={enabled} />
                      <span>
                        {t(
                          pendingReminder === card.id
                            ? "reminderSaving"
                            : enabled
                              ? "reminderOn"
                              : "remindMe"
                        )}
                      </span>
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p role="status" className="text-sm text-ink-2">
            {upcomingCards?.length
              ? catalogue("noCardsMatchTheseFilters")
              : t("noUpcomingCards")}
          </p>
        )}
      </section>
    );
  }
  const market = (
    <MarketView
      browseOnly
      blackMarket={
        showAuctions ? "auctions" : showLastEdition ? "results" : "upcoming"
      }
      initialNavigation={saved && saved.last === showLastEdition ? saved : null}
      onRememberNavigation={navigation => {
        if (viewerId && editionId) {
          rememberBlackMarketReturn({
            ...navigation,
            viewerId,
            editionId,
            last: showLastEdition,
            personal: showLastEdition ? myWonCards : myBids
          });
        }
      }}
      cardPreview={
        showAuctions
          ? undefined
          : { cards: previewCards, render: renderClosedCards }
      }
      browseActions={editionSwitch}
      bidFilter={
        showAuctions ? { active: myBids, onChange: setMyBids } : undefined
      }
      browseEmpty={myBids ? t("noMyBids") : undefined}
      rarityOptions={["LR", "SSR"]}
      lists={
        visibleAuctions
          ? { active: visibleAuctions, mine: [], won: [], sold: [] }
          : undefined
      }
    />
  );
  return (
    <main
      id="main-content"
      className="yk-black-market"
      data-market-closed={!open || undefined}
    >
      <div className="yk-card-browse-page yk-black-market-content mx-auto">
        <header className="yk-black-market-hero">
          <Link href="/events" className="yk-black-market-back">
            <span aria-hidden="true">←</span> {t("back")}
          </Link>
          <h1>{t("title")}</h1>
          {deadline && (
            <div className="yk-black-market-edition-clock">
              <EventBannerClockIcon />
              <span>{t(upcoming ? "opensIn" : "endsIn")}</span>
              <MarketCountdown
                end={deadline}
                initial={now}
                live={!!onReminderChange}
              />
            </div>
          )}
          {hasEditionTabs ? (
            <div
              className="yk-black-market-edition-tabs"
              role="tablist"
              aria-label={t("editionTabs")}
              onKeyDown={event => {
                if (
                  !(event.target instanceof HTMLElement) ||
                  event.target.getAttribute("role") !== "tab" ||
                  !["ArrowLeft", "ArrowRight", "Home", "End"].includes(
                    event.key
                  )
                )
                  return;
                event.preventDefault();
                const current = editionTabs.findIndex(
                  tab => tab.id === editionTab
                );
                const length = editionTabs.length;
                const step = event.key === "ArrowRight" ? 1 : -1;
                const next =
                  editionTabs[
                    event.key === "Home"
                      ? 0
                      : event.key === "End"
                        ? length - 1
                        : (current + step + length) % length
                  ].id;
                setSection(next);
                event.currentTarget
                  .querySelector<HTMLButtonElement>(
                    `#black-market-edition-tab-${next}`
                  )
                  ?.focus();
              }}
            >
              {editionTabs.map(({ id, label, topic }) => (
                <div
                  key={id}
                  role="presentation"
                  className="yk-black-market-segment"
                  data-active={editionTab === id || undefined}
                >
                  <button
                    id={`black-market-edition-tab-${id}`}
                    type="button"
                    role="tab"
                    aria-selected={editionTab === id}
                    aria-controls={`black-market-edition-panel-${id}`}
                    tabIndex={editionTab === id ? 0 : -1}
                    onClick={() => setSection(id)}
                  >
                    {label}
                  </button>
                  {helpButton(topic, label)}
                </div>
              ))}
            </div>
          ) : (
            <div className="yk-black-market-standalone">
              {upcoming ? t("nextEdition") : t("auctionTab")}
              {upcoming
                ? helpButton("preview", t("nextEdition"))
                : helpButton("auctions", t("auctionTab"))}
            </div>
          )}
        </header>
        {help && <MarketHelp topic={help} onClose={() => setHelp(undefined)} />}
        <div className="yk-black-market-board">
          {!open && viewerId && (
            <div className="mb-3 flex justify-end">
              <button
                type="button"
                className="yk-black-market-results-link"
                aria-haspopup="dialog"
                onClick={() => setShowHistory(true)}
              >
                {t("altar.history")}
              </button>
            </div>
          )}
          {showHistory && <DealHistory onClose={() => setShowHistory(false)} />}
          {notice && (
            <p role="status" className="mb-4 text-sm text-ink-2">
              {notice}
            </p>
          )}
          {activityFailed && !open && (
            <p role="status" className="yk-black-market-section-notice">
              {t("activityUnavailable")}
            </p>
          )}
          {hasEditionTabs ? (
            <>
              {editionTabs.map(({ id }) => (
                <div
                  key={id}
                  id={`black-market-edition-panel-${id}`}
                  role="tabpanel"
                  aria-labelledby={`black-market-edition-tab-${id}`}
                  hidden={editionTab !== id}
                >
                  {editionTab === id &&
                    (id === "altar" ? (
                      <DealPanel
                        draft={dealDraft}
                        onDraftChange={setDealDraft}
                        session={
                          viewerId && editionId
                            ? JSON.stringify([viewerId, editionId])
                            : undefined
                        }
                        closed={dealClosed}
                        onHold={onHoldDeal}
                      />
                    ) : (
                      market
                    ))}
                </div>
              ))}
            </>
          ) : (
            (hasCurrentEdition || lastEdition) && market
          )}
        </div>
      </div>
    </main>
  );
}
