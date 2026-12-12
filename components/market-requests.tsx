"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import {
  MarketNavigation,
  MarketPersonalFilter
} from "@/components/market-navigation";
import { YokaiCard } from "@/components/yokai-card";
import { CardShell } from "@/components/card-shell";
import { MarketFilterPanel } from "@/components/market-filter-panel";
import { RequestPricing } from "@/components/market-request-pricing";
import { RequestBinders } from "@/components/market-request-binders";
import { binderIdentity } from "@/lib/ui/binder-identity";
import { StyledPlayerName } from "@/components/styled-player-name";
import { StyledPlayerAvatar } from "@/components/styled-player-avatar";
import { useFormatter, useTranslations } from "next-intl";
import { Button, Modal, Karas, StatusPill } from "@/components/ui";
import { remaining } from "@/lib/ui/auction-presentation";
import {
  invalidatePlayerSnapshots,
  getCataloguePage,
  cardFilterParam,
  type Card,
  type PaniniAlbumProgress,
  type Rarity
} from "@/lib/data/cards";
import {
  browseRequests,
  cancelRequest,
  createRequests,
  getRequestOwnedCounts,
  getRequestBinderCards,
  fillRequest,
  setRequestNotifications,
  type MarketRequest,
  type RequestPage,
  type RequestDraft
} from "@/lib/data/market-requests";
import { startVisiblePolling } from "@/lib/ui/visible-polling";
import {
  collectRequestCards,
  isRequestPrice,
  MAX_REQUEST_BATCH
} from "@/lib/ui/market-request-drafts";

const RequestCatalogue = dynamic(() =>
  import("@/components/community-views").then(module => module.SearchView)
);

function useRequestError() {
  const t = useTranslations("marketRequests");
  return useCallback(
    (error: unknown) => {
      const key = error instanceof Error ? error.message : "";
      return t.has(`errors.${key}`) ? t(`errors.${key}`) : t("errors.generic");
    },
    [t]
  );
}

export function RequestSale({
  request,
  onChange
}: {
  request: MarketRequest;
  onChange: () => void;
}) {
  const t = useTranslations("marketRequests"),
    format = useFormatter(),
    message = useRequestError();
  const [open, setOpen] = useState(false),
    [copy, setCopy] = useState(request.copies[0]?.id ?? ""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const selling = useRef(false);
  const selectedCopy =
    request.copies.find(item => item.id === copy) ?? request.copies[0];
  async function sell() {
    if (selling.current || !selectedCopy) return;
    selling.current = true;
    setBusy(true);
    setError("");
    try {
      const result = await fillRequest(request.id, selectedCopy.id);
      onChange();
      if (result.status === "expired") setError(t("errors.REQUEST_CLOSED"));
      else setOpen(false);
    } catch (e) {
      setError(message(e));
      onChange();
    } finally {
      selling.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        className="yk-bid-quick yk-karas-gold"
        onClick={() => setOpen(true)}
        disabled={!request.copies.length}
      >
        {t("sell", { amount: request.price })}
      </Button>
      <Modal
        className="yk-request-sale-modal"
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        title={t("confirmSale")}
      >
        <div className="yk-request-sale-layout">
          <div className="yk-request-sale-art">
            <CardShell>
              <YokaiCard {...request.card} imageSizes="280px" />
            </CardShell>
          </div>
          <div className="space-y-4 min-w-0">
            <p>
              {request.card.name} · {request.card.rarity}
              {request.card.shiny ? " ✧" : ""}
              {request.card.isEvolved ? " Evolved" : ""}
            </p>
            <label className="block">
              {t("chooseCopy")}
              <select
                className="yk-field-control mt-2 w-full"
                value={selectedCopy?.id ?? ""}
                disabled={busy}
                onChange={e => setCopy(e.target.value)}
              >
                {request.copies.map((item, index) => (
                  <option key={item.id} value={item.id}>
                    {t("copyNumber", { index: index + 1 })}
                  </option>
                ))}
              </select>
            </label>
            {selectedCopy && (
              <p className="text-sm">
                {t("copy", {
                  index: request.copies.indexOf(selectedCopy) + 1,
                  date: format.dateTime(new Date(selectedCopy.obtainedAt))
                })}
              </p>
            )}
            <p>{t("net", { amount: request.net })}</p>
            <p className="text-sm text-ink-3">{t("immediate")}</p>
            {error && <p role="alert">{error}</p>}
            <Button
              className="yk-bid-quick yk-karas-gold"
              disabled={busy || !selectedCopy}
              onClick={() => void sell()}
            >
              {busy ? t("working") : t("sell", { amount: request.price })}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

export function CreateRequest({
  card,
  onChange
}: {
  card?: Card & { isEvolved?: boolean };
  onChange?: () => void;
}) {
  const t = useTranslations("marketRequests"),
    message = useRequestError();
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const submitting = useRef(false);
  const [selected, setSelected] = useState<RequestDraft[]>([]);
  const [pricing, setPricing] = useState(false);
  const [binder, setBinder] = useState<PaniniAlbumProgress>();
  const [matchingTotal, setMatchingTotal] = useState(0);
  const [missingOnly, setMissingOnly] = useState(false);
  const [ownedCounts, setOwnedCounts] = useState<Record<string, number>>({});
  const [ownershipError, setOwnershipError] = useState(false);
  const [selectingAll, setSelectingAll] = useState(false);
  const selecting = useRef<AbortController | null>(null);
  const sequence = useRef(0);
  useEffect(
    () => () => {
      sequence.current++;
      selecting.current?.abort();
    },
    []
  );
  const readCatalogue = useCallback(
    (args: Parameters<typeof getCataloguePage>[0]) => {
      if (!binder) return Promise.reject(new Error("INVALID_REQUEST"));
      return getRequestBinderCards(binderIdentity(binder), missingOnly, args);
    },
    [missingOnly, binder]
  );
  const loadCatalogue = useCallback(
    async (args: Parameters<typeof getCataloguePage>[0]) => {
      const id = ++sequence.current;
      const result = await readCatalogue(args);
      if (sequence.current === id) {
        setMatchingTotal(result.total);
      }
      try {
        const counts = await getRequestOwnedCounts(
          result.cards.map(item => item.id)
        );
        if (sequence.current === id) {
          setOwnedCounts(current => ({ ...current, ...counts }));
          setOwnershipError(false);
        }
      } catch {
        if (sequence.current === id) {
          setOwnershipError(true);
          setOwnedCounts(current =>
            Object.fromEntries(
              Object.entries(current).filter(
                ([id]) => !result.cards.some(card => card.id === id)
              )
            )
          );
        }
      }
      return result;
    },
    [readCatalogue]
  );
  function addCards(cards: Card[]) {
    const additions = cards.filter(
      item => !selected.some(draft => draft.card.id === item.id)
    );
    if (selected.length + additions.length > MAX_REQUEST_BATCH) {
      setError(t("errors.REQUEST_BATCH_TOO_LARGE"));
      return;
    }
    setSelected([
      ...selected,
      ...additions.map(item => ({
        card: item,
        price: "",
        key: crypto.randomUUID()
      }))
    ]);
    setError("");
  }
  async function selectAll(filters: Parameters<typeof getCataloguePage>[0]) {
    const controller = new AbortController();
    selecting.current?.abort();
    selecting.current = controller;
    setSelectingAll(true);
    setError("");
    try {
      const cards = await collectRequestCards(
        readCatalogue,
        filters,
        controller.signal
      );
      if (!controller.signal.aborted) addCards(cards);
    } catch (e) {
      if (!controller.signal.aborted) setError(message(e));
    } finally {
      if (selecting.current === controller) {
        selecting.current = null;
        setSelectingAll(false);
      }
    }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting.current || !selected.length) return;
    if (selected.some(item => !isRequestPrice(item.price))) {
      setError(t("errors.INVALID_REQUEST"));
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      await createRequests(selected);
      setOpen(false);
      setSelected([]);
      onChange?.();
    } catch (e) {
      const unavailable =
        e instanceof Error && e.message === "REQUEST_NO_UNLOCKED_COPY"
          ? selected.find(item => item.card.id === e.cause)
          : undefined;
      if (unavailable && selected.length > 1) {
        setSelected(selected.filter(item => item !== unavailable));
        setError(
          t("errors.unavailableDraft", { cardName: unavailable.card.name })
        );
      } else setError(message(e));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          sequence.current++;
          selecting.current?.abort();
          setSelectingAll(false);
          setOwnedCounts({});
          setMissingOnly(false);
          setBinder(undefined);
          setMatchingTotal(0);
          setOwnershipError(false);
          setError("");
          setSelected(
            card ? [{ card, price: "", key: crypto.randomUUID() }] : []
          );
          setPricing(!!card);
          setOpen(true);
        }}
      >
        {t("create")}
      </Button>
      <Modal
        className={
          pricing
            ? "yk-request-sale-modal yk-request-pricing-modal"
            : binder
              ? "yk-request-catalogue-modal yk-request-selection-modal"
              : "yk-request-catalogue-modal"
        }
        open={open}
        onClose={() => {
          if (!busy) {
            sequence.current++;
            selecting.current?.abort();
            setOpen(false);
          }
        }}
        title={t("create")}
        hideTitle={!!binder}
        headerActions={
          binder ? (
            <>
              <div className="yk-request-heading" aria-live="polite">
                <p>{t(pricing ? "pricingStep" : "selectionStep")}</p>
                <h3>{pricing ? t("pricingTitle") : binder.license}</h3>
              </div>
              <button
                type="button"
                className="yk-request-header-back"
                disabled={busy || selectingAll}
                aria-label={t(pricing ? "editSelection" : "backToBinders")}
                title={t(pricing ? "editSelection" : "backToBinders")}
                onClick={() => {
                  sequence.current++;
                  if (pricing) setPricing(false);
                  else {
                    setBinder(undefined);
                    setMatchingTotal(0);
                  }
                  setError("");
                }}
              >
                <svg
                  aria-hidden="true"
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M19 12H5m7-7-7 7 7 7" />
                </svg>
              </button>
            </>
          ) : undefined
        }
      >
        {pricing && (
          <RequestPricing
            drafts={selected}
            onChange={setSelected}
            busy={busy}
            error={error}
            onSubmit={event => void submit(event)}
          />
        )}
        {!pricing && !binder && (
          <RequestBinders
            onChoose={value => {
              sequence.current++;
              setMatchingTotal(0);
              setBinder(value);
              setError("");
            }}
          />
        )}
        {binder && (
          <div className="yk-request-selection" hidden={pricing}>
            <div className="yk-request-selection-content">
              <p className="mb-3 text-xs text-ink-2">{t("eligibilityHint")}</p>
              {ownershipError && (
                <p role="status">{t("ownershipUnavailable")}</p>
              )}
              <fieldset
                disabled={selectingAll}
                aria-busy={selectingAll}
                className="yk-request-catalogue-fieldset"
              >
                <RequestCatalogue
                  key={binderIdentity(binder)}
                  loadPage={loadCatalogue}
                  renderActions={(filters, loading, resetPage) => (
                    <div className="yk-request-selection-tools">
                      <label className="yk-request-missing-filter">
                        <input
                          type="checkbox"
                          checked={missingOnly}
                          onChange={event => {
                            sequence.current++;
                            setMatchingTotal(0);
                            setMissingOnly(event.target.checked);
                            resetPage();
                          }}
                        />
                        {t("missingCards")}
                      </label>
                      <div className="yk-request-select-matching">
                        <Button
                          variant="secondary"
                          disabled={loading || !matchingTotal}
                          aria-label={
                            selectingAll
                              ? t("selectingMatching")
                              : t("selectMatching", { count: matchingTotal })
                          }
                          onClick={() => void selectAll(filters)}
                        >
                          {selectingAll
                            ? t("selectingMatching")
                            : t("selectAllShort")}
                          <small>{t("allPagesHint")}</small>
                        </Button>
                      </div>
                    </div>
                  )}
                  renderCard={item => (
                    <div className="yk-request-choice">
                      <button
                        type="button"
                        className="yk-catalogue-card yk-request-card-choice"
                        disabled={missingOnly && ownedCounts[item.id] !== 0}
                        aria-pressed={selected.some(
                          draft => draft.card.id === item.id
                        )}
                        aria-label={t("selectCard", {
                          name: item.name,
                          rarity: item.rarity
                        })}
                        onClick={() => {
                          if (selected.some(draft => draft.card.id === item.id))
                            setSelected(
                              selected.filter(
                                draft => draft.card.id !== item.id
                              )
                            );
                          else addCards([item]);
                        }}
                      >
                        <CardShell interactive={ownedCounts[item.id] !== 0}>
                          <YokaiCard
                            {...item}
                            animated={false}
                            className={
                              ownedCounts[item.id] === 0
                                ? "yk-panini-missing-card"
                                : undefined
                            }
                          />
                        </CardShell>
                        <span
                          className="yk-request-card-check"
                          aria-hidden="true"
                        >
                          {selected.some(draft => draft.card.id === item.id)
                            ? "✓"
                            : "+"}
                        </span>
                      </button>
                      <p
                        className={
                          (ownedCounts[item.id] ?? 0) > 0
                            ? "yk-market-owned yk-request-owned"
                            : "yk-request-ownership-status"
                        }
                      >
                        {ownedCounts[item.id] === undefined
                          ? ownershipError
                            ? t("ownershipUnavailable")
                            : t("checkingOwned")
                          : ownedCounts[item.id] > 0
                            ? t("ownedCopies", { count: ownedCounts[item.id] })
                            : t("notOwned")}
                      </p>
                    </div>
                  )}
                />
              </fieldset>
            </div>
            <footer className="yk-request-selection-bar">
              <div className="yk-request-selection-summary">
                <div className="yk-request-selection-count">
                  <strong role="status">
                    {t("selectionCount", { count: selected.length })}
                  </strong>
                  {selected.length > 0 && (
                    <Button
                      variant="secondary"
                      className="yk-request-clear-selection"
                      disabled={selectingAll}
                      onClick={() => setSelected([])}
                    >
                      {t("clearSelection")}
                    </Button>
                  )}
                </div>
                <Button
                  className="yk-request-next-step"
                  disabled={selectingAll || !selected.length}
                  onClick={() => {
                    sequence.current++;
                    setError("");
                    setPricing(true);
                  }}
                >
                  {t("setPrices")}
                  <span aria-hidden="true">→</span>
                </Button>
              </div>
              {error && <p role="alert">{error}</p>}
            </footer>
          </div>
        )}
      </Modal>
    </>
  );
}

export function CardRequests({
  card
}: {
  card: Card & { isEvolved?: boolean };
}) {
  const t = useTranslations("marketRequests"),
    message = useRequestError();
  const [best, setBest] = useState<MarketRequest>(),
    [error, setError] = useState("");
  const refresh = useCallback(async () => {
    try {
      const page = await browseRequests({
        p_card_id: card.id,
        p_owned: true,
        p_shiny: !!card.shiny,
        p_evolved: !!card.isEvolved,
        p_rarity: card.rarity,
        p_limit: 2
      });
      setBest(page.items.find(r => !r.mine));
      setError("");
    } catch (e) {
      setError(message(e));
    }
  }, [card.id, card.rarity, card.shiny, card.isEvolved, message]);
  useEffect(() => startVisiblePolling(refresh, 15000), [refresh]);
  return (
    <section className="mt-4 flex flex-wrap gap-3" aria-label={t("title")}>
      <CreateRequest card={card} onChange={() => void refresh()} />
      {best && (
        <div className="w-full space-y-2">
          <p>{t("best", { amount: best.price })}</p>
          <RequestSale request={best} onChange={() => void refresh()} />
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm">
          {error}
        </p>
      )}
    </section>
  );
}

export default function MarketRequests({
  pageHeading
}: {
  pageHeading?: ReactNode;
}) {
  const params = useSearchParams();
  const mine = params.get("view") === "mine";
  const id = params.get("notice");
  const notice =
    !mine && id && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)
      ? id
      : null;
  return (
    <MarketRequestsContent
      key={notice ?? String(mine)}
      notice={notice}
      mine={mine}
      pageHeading={pageHeading}
    />
  );
}
function MarketRequestsContent({
  mine,
  notice,
  pageHeading
}: {
  mine: boolean;
  notice: string | null;
  pageHeading?: ReactNode;
}) {
  const t = useTranslations("marketRequests"),
    market = useTranslations("market"),
    format = useFormatter(),
    message = useRequestError();
  const [page, setPage] = useState<RequestPage>(),
    [query, setQuery] = useState(""),
    [owned, setOwned] = useState(false),
    [pageNumber, setPageNumber] = useState(0),
    [error, setError] = useState("");
  const [busy, setBusy] = useState(false),
    [now, setNow] = useState(0);
  const [notificationPending, setNotificationPending] = useState<boolean>();
  const [rarities, setRarities] = useState<Rarity[]>([]);
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<"desc" | "asc" | "end" | "popular">("desc");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const sequence = useRef(0);
  const observed = useRef(new Map<string, string>());
  const refresh = useCallback(async () => {
    const id = ++sequence.current;
    try {
      const next = await browseRequests({
        p_query: query,
        p_owned: owned,
        ...(notice && { p_notice: notice }),
        p_mine: mine,
        p_rarity: cardFilterParam(rarities),
        p_category: category,
        p_sort: sort,
        p_limit: 51,
        p_offset: pageNumber * 50
      });
      if (sequence.current === id) {
        for (const r of next.items) {
          if (
            r.mine &&
            observed.current.get(r.id) === "open" &&
            r.status !== "open"
          )
            invalidatePlayerSnapshots(
              r.status === "filled" ? ["balance", "collection"] : ["balance"]
            );
          observed.current.set(r.id, r.status);
        }
        setPage(next);
        setError("");
      }
    } catch (e) {
      if (sequence.current === id) setError(message(e));
    }
  }, [
    query,
    owned,
    mine,
    notice,
    rarities,
    category,
    sort,
    pageNumber,
    message
  ]);
  useEffect(() => startVisiblePolling(refresh, 15000), [refresh]);
  useEffect(() => {
    const update = () => setNow(Date.now());
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, []);
  async function cancel(id: string) {
    setBusy(true);
    try {
      const status = await cancelRequest(id);
      await refresh();
      if (status === "filled") setError(t("errors.REQUEST_CLOSED"));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function preference(enabled: boolean) {
    setNotificationPending(enabled);
    setBusy(true);
    try {
      await setRequestNotifications(enabled);
      await refresh();
    } catch (e) {
      setError(message(e));
    } finally {
      setNotificationPending(undefined);
      setBusy(false);
    }
  }
  return (
    <section className="yk-market yk-market-requests" aria-label={t("title")}>
      <header className="yk-market-heading">
        {pageHeading}
        <div className="yk-collection-toolbar yk-market-toolbar-band">
          <MarketNavigation active={mine ? "myRequests" : "requests"} />
          <button
            type="button"
            className="yk-mobile-filter-trigger"
            aria-expanded={filtersOpen}
            aria-controls="request-filters"
            onClick={() => setFiltersOpen(true)}
          >
            {market("filters")}
          </button>
        </div>
      </header>
      <h2 className="sr-only">{t(mine ? "mine" : "open")}</h2>
      <p className="yk-request-description">{t("description")}</p>
      <div className="yk-collection-layout">
        <MarketFilterPanel
          id="request-filters"
          open={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          query={query}
          setQuery={value => {
            setQuery(value);
            setPageNumber(0);
          }}
          resetDisabled={
            !query && !owned && !rarities.length && !category && sort === "desc"
          }
          onReset={() => {
            setQuery("");
            setOwned(false);
            setRarities([]);
            setCategory("");
            setSort("desc");
            setPageNumber(0);
          }}
          rarity={rarities}
          toggleRarity={value => {
            setRarities(current =>
              current.includes(value)
                ? current.filter(r => r !== value)
                : [...current, value]
            );
            setPageNumber(0);
          }}
          categories={page?.categories ?? []}
          category={category}
          setCategory={value => {
            setCategory(value);
            setPageNumber(0);
          }}
          extras={
            <div className="yk-request-extras">
              {!notice && (
                <label className="flex items-center gap-3">
                  <input
                    type="checkbox"
                    checked={owned}
                    onChange={e => {
                      setOwned(e.target.checked);
                      setPageNumber(0);
                    }}
                  />
                  {t("owned")}
                </label>
              )}
              <label className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={
                    notificationPending ?? page?.notificationsEnabled ?? false
                  }
                  disabled={!page || busy}
                  onChange={e => void preference(e.target.checked)}
                />
                {t("notifications")}
              </label>
              <CreateRequest onChange={() => void refresh()} />
            </div>
          }
          personal={
            <MarketPersonalFilter active={mine ? "myRequests" : "requests"} />
          }
          sort={sort}
          sortOptions={["desc", "asc", "end"]}
          setSort={value => {
            setSort(value);
            setPageNumber(0);
          }}
        />
        <div className="yk-collection-main">
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
          {notice && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-bold">{t("sellerOffers")}</h2>
              <Link
                href="/market/requests"
                className="text-sm text-accent-gold underline underline-offset-4"
              >
                {t("seeAllRequests")}
              </Link>
            </div>
          )}
          {!page && !error && <p role="status">{t("loading")}</p>}
          {page?.items.length === 0 && (
            <p>
              {t(
                notice && !query && !rarities.length && !category && !pageNumber
                  ? "noSellerOffers"
                  : "empty"
              )}
            </p>
          )}
          <ul className="yk-card-grid yk-market-list yk-request-list">
            {page?.items.slice(0, 50).map(r => {
              const active =
                r.status === "open" && (!now || Date.parse(r.expiresAt) > now);
              const countdown = remaining(r.expiresAt, now);
              const seconds = countdown.seconds;
              return (
                <li key={r.id} className="yk-market-tile yk-request-tile">
                  <CardShell>
                    <YokaiCard {...r.card} imageSizes="100vw" />
                  </CardShell>
                  <div className="yk-market-tile-meta yk-request-meta">
                    <h3 className="sr-only">{r.card.name}</h3>
                    <Link
                      className="yk-market-seller yk-request-buyer"
                      href={`/profile/${encodeURIComponent(r.buyer.pseudo)}`}
                    >
                      <StyledPlayerAvatar
                        name={r.buyer.pseudo}
                        image={r.buyer.avatarUrl ?? undefined}
                        cosmetics={r.buyer.profileStyle}
                        size={28}
                      />
                      <StyledPlayerName
                        name={r.buyer.pseudo}
                        playerId={r.buyerId}
                        cosmetics={r.buyer.profileStyle}
                      />
                    </Link>
                    {r.copies.length > 0 && (
                      <span className="yk-market-owned">
                        <svg aria-hidden="true" viewBox="0 0 16 16" fill="none">
                          <path
                            d="m3 8 3 3 7-7"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        </svg>
                        {t("ownedCard")}
                      </span>
                    )}
                    <div
                      className="yk-market-tile-line"
                      data-large-price={r.price >= 1_000_000 ? "" : undefined}
                    >
                      {active ? (
                        <span
                          className={`yk-market-timer ${seconds < 300 ? "yk-urgency-critical" : seconds < 3600 ? "yk-urgency-soon" : ""}`}
                          aria-live="off"
                          aria-label={
                            now
                              ? t("remaining", {
                                  days: Math.floor(seconds / 86400),
                                  hours: Math.floor(seconds / 3600) % 24,
                                  minutes: Math.floor(seconds / 60) % 60
                                })
                              : t("loading")
                          }
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9" />
                          </svg>
                          {now ? countdown.text : "--:--:--"}
                        </span>
                      ) : (
                        <StatusPill tone="neutral">
                          {t(
                            `status.${r.refundPending ? "expiredPending" : r.status === "open" ? "expired" : r.status}`
                          )}
                        </StatusPill>
                      )}
                      <Karas amount={r.price} className="yk-market-price" />
                    </div>
                    {active &&
                      (r.mine ? (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void cancel(r.id)}
                        >
                          {t("cancel")}
                        </Button>
                      ) : r.copies.length > 0 ? (
                        <RequestSale
                          request={r}
                          onChange={() => void refresh()}
                        />
                      ) : (
                        <p className="text-sm">{t("noCopy")}</p>
                      ))}
                    {r.mine &&
                      (r.refundPending || (r.status === "open" && !active)) && (
                        <Button
                          variant="secondary"
                          disabled={busy}
                          onClick={() => void cancel(r.id)}
                        >
                          {t("refund")}
                        </Button>
                      )}
                    {r.saleId && (
                      <Link
                        className="yk-button-secondary"
                        href={`/market/${r.saleId}`}
                      >
                        {t("receipt")}
                      </Link>
                    )}
                    {!active && (
                      <p className="text-xs text-ink-3">
                        {format.dateTime(new Date(r.createdAt))}
                      </p>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap gap-3">
            {pageNumber > 0 && (
              <Button
                variant="secondary"
                onClick={() => setPageNumber(n => n - 1)}
              >
                {t("previous")}
              </Button>
            )}
            {page && page.items.length > 50 && (
              <Button
                variant="secondary"
                onClick={() => setPageNumber(n => n + 1)}
              >
                {t("more")}
              </Button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
