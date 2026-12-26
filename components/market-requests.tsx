"use client";
import { MasterWarning } from "@/components/trade-card-effects";
import {
  CommerceNotice,
  useCommerceAccess
} from "@/components/commerce-access";
import { cardRarityLabel } from "@/lib/ui/card-rarity-label";

import {
  useSyncExternalStore,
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
import {
  CopySummary,
  useMysterySale,
  useSaleChanges,
  RequestReview,
  selectRequest,
  type Review
} from "@/components/market-request-actions";
import { RequestPricing } from "@/components/market-request-pricing";
import { RequestBinders } from "@/components/market-request-binders";
import { binderIdentity, type BinderIdentity } from "@/lib/ui/binder-identity";
import { StyledPlayerName } from "@/components/styled-player-name";
import { StyledPlayerAvatar } from "@/components/styled-player-avatar";
import { useFormatter, useTranslations } from "next-intl";
import {
  Button,
  Modal,
  Karas,
  StatusPill,
  NotificationBellIcon
} from "@/components/ui";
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
  refreshSales,
  requestQuotes,
  draftStorageKey,
  type AlertFilters,
  browseRequests,
  cancelRequest,
  createRequests,
  getActiveRequestCount,
  getRequestOwnedCounts,
  getCardRequestStatus,
  type CardRequestStatus,
  getRequestBinderCards,
  applyRequestAction,
  type SelectedRequest,
  type RequestAction,
  setRequestNotifications,
  type MarketRequest,
  type RequestPage,
  type RequestDraft
} from "@/lib/data/market-requests";
import {
  startVisiblePolling,
  startMarketPolling
} from "@/lib/ui/visible-polling";
import {
  requestedPrice,
  defaultSaleCopy,
  collectRequestCards,
  isRequestPrice,
  isRequestPriceInput,
  MAX_ACTIVE_REQUESTS,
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
  balance,
  preferredCopyId,
  onSold,
  onChange
}: {
  preferredCopyId?: string;
  onSold?: (copyId: string) => void;
  request: MarketRequest;
  balance?: number;
  onChange: () => void;
}) {
  const t = useTranslations("marketRequests"),
    format = useFormatter(),
    message = useRequestError();
  const commerce = useCommerceAccess();
  const [open, setOpen] = useState(false),
    [copy, setCopy] = useState(
      () => defaultSaleCopy(request.copies, preferredCopyId) ?? ""
    ),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const selling = useRef(false);
  const [confirmed, setConfirmed] = useState(false);
  const [quoted, setQuoted] = useState(request.price);
  const changed = quoted !== request.price;
  const last = (request.ownedCount ?? request.copies.length) <= 1;
  const selectedCopy = request.copies.find(item => item.id === copy);
  const mystery = useMysterySale(
    selectedCopy?.isMystery ? [selectedCopy.id] : [],
    busy
  );
  const needsConfirmation = mystery.blocked || (last && !confirmed);
  async function sell() {
    if (changed || selling.current || !selectedCopy || needsConfirmation)
      return;
    selling.current = true;
    setBusy(true);
    setError("");
    try {
      await applyRequestAction(
        "sell",
        [{ request, key: request.id, copyId: selectedCopy.id }],
        undefined,
        last && confirmed,
        mystery.confirmed
      );
      onSold?.(selectedCopy.id);
      onChange();
      setOpen(false);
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
        aria-label={t("sell", { amount: request.price })}
        onClick={() => {
          setQuoted(request.price);
          setCopy(defaultSaleCopy(request.copies, preferredCopyId) ?? "");
          mystery.reset();
          setConfirmed(false);
          setError("");
          setOpen(true);
        }}
        disabled={commerce !== "allowed" || !request.copies.length}
      >
        {t("sellShort")}
      </Button>
      <CommerceNotice state={commerce} />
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
              <YokaiCard
                {...request.card}
                instanceId={selectedCopy?.id}
                imageSizes="280px"
              />
            </CardShell>
          </div>
          <div className="space-y-4 min-w-0">
            <p>
              {request.card.name} ·{" "}
              {cardRarityLabel(
                request.card.rarity,
                request.card.shiny,
                request.card.isEvolved
              )}
            </p>
            <label className="block">
              {t("chooseCopy")}
              <select
                className="yk-field-control mt-2 w-full"
                value={selectedCopy?.id ?? ""}
                disabled={busy}
                onChange={e => {
                  mystery.reset();
                  setConfirmed(false);
                  setCopy(e.target.value);
                }}
              >
                {!selectedCopy && (
                  <option value="" disabled>
                    {t("chooseCopy")}
                  </option>
                )}
                {request.copies.map((item, index) => (
                  <option key={item.id} value={item.id}>
                    {t("copyNumber", { index: index + 1 })}
                    {item.isMystery && " · " + t("mysteryCopy")}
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
            <CopySummary request={request} />
            <div className="space-y-1">
              <p className="text-sm text-ink-3">
                {t("saleBreakdown", {
                  gross: request.price,
                  fee: request.price - request.net
                })}
              </p>
              <strong>{t("net", { amount: request.net })}</strong>
            </div>
            {balance != null && (
              <p className="text-sm">
                {t("balanceAfterSale", { amount: balance + request.net })}
              </p>
            )}
            <p className="text-sm text-ink-3">{t("immediate")}</p>
            {open && selectedCopy && (
              <MasterWarning
                action="sale"
                cards={[{ instanceId: selectedCopy.id }]}
              />
            )}
            {mystery.warning}
            {last && (
              <label className="yk-request-warning">
                <input
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy}
                  onChange={event => setConfirmed(event.target.checked)}
                />
                {t("lastCopy")}
              </label>
            )}
            {changed ? (
              <p role="alert">{t("errors.REQUEST_PRICE_CHANGED")}</p>
            ) : (
              error && <p role="alert">{error}</p>
            )}
            <Button
              className="yk-bid-quick yk-karas-gold"
              disabled={changed || busy || !selectedCopy || needsConfirmation}
              aria-label={
                busy ? t("working") : t("sell", { amount: request.price })
              }
              onClick={() => void sell()}
            >
              {busy ? t("working") : t("confirmAction")}
            </Button>
          </div>
        </div>
      </Modal>
    </>
  );
}

export function CreateRequest({
  card,
  initialBinder,
  onPreview,
  disabled,
  onChange
}: {
  card?: Card & { isEvolved?: boolean };
  initialBinder?: BinderIdentity;
  onPreview?: () => void;
  disabled?: boolean;
  onChange?: () => void;
}) {
  const t = useTranslations("marketRequests"),
    message = useRequestError();
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const submitting = useRef(false);
  const [selected, setSelected] = useState<RequestDraft[]>([]);
  const [activeCount, setActiveCount] = useState<number>();
  const commerce = useCommerceAccess(!onPreview);
  const free = Math.max(0, MAX_ACTIVE_REQUESTS - (activeCount ?? 0));
  const overLimit = selected.length > free;
  useEffect(() => {
    if (!open) return;
    let active = true;
    const stop = startVisiblePolling(() => {
      void getActiveRequestCount().then(
        count => {
          if (active && Number.isInteger(count)) setActiveCount(count);
        },
        () => {
          /* The server still enforces the limit if the counter is unavailable. */
        }
      );
    }, 30000);
    return () => {
      active = false;
      stop();
    };
  }, [open]);
  const [autoCancel, setAutoCancel] = useState(true);
  const [pricing, setPricing] = useState(false);
  const [binder, setBinder] = useState<BinderIdentity>();
  const [published, setPublished] = useState(0);
  type SavedDraft = {
    items: RequestDraft[];
    binder?: BinderIdentity;
    pricing: boolean;
    missingOnly: boolean;
    autoCancel: boolean;
  };
  const [saved, setSaved] = useState<SavedDraft>();
  const storage = useRef<string | undefined>(undefined);
  const extendedPage = useRef(false);
  const [blocked, setBlocked] = useState<string[]>([]);
  function discardSaved() {
    setSaved(undefined);
    try {
      if (storage.current) sessionStorage.removeItem(storage.current);
    } catch {
      /* Storage is optional. */
    }
  }
  async function findDraft() {
    storage.current = undefined;
    const scope = card
      ? [card.id, card.rarity, !!card.shiny, !!card.isEvolved].join("/")
      : initialBinder
        ? "binder/" + binderIdentity(initialBinder)
        : "market";
    try {
      const key = await draftStorageKey(scope);
      if (!key) return;
      storage.current = key;
      const raw = sessionStorage.getItem(key);
      if (raw) {
        const draft = JSON.parse(raw) as SavedDraft;
        if (
          Array.isArray(draft.items) &&
          draft.items.length &&
          draft.items.length <= MAX_REQUEST_BATCH &&
          draft.items.every(
            i =>
              i?.card?.id &&
              i.key &&
              typeof i.price === "string" &&
              isRequestPriceInput(i.price)
          )
        )
          setSaved(draft);
      }
    } catch {
      /* Closing and reopening still works without browser storage. */
    }
  }
  function keepDraft() {
    if (!selected.length || (card && !selected[0].price)) return;
    const draft = { items: selected, binder, pricing, missingOnly, autoCancel };
    setSaved(draft);
    try {
      if (storage.current)
        sessionStorage.setItem(storage.current, JSON.stringify(draft));
    } catch {
      /* Keep the in-memory draft. */
    }
  }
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
        setMatchingTotal(result.available ?? result.total);
      }
      try {
        const rows = result.cards as (Card & { ownedCount?: number })[];
        const embedded =
          rows.length > 0 &&
          rows.every(item => typeof item.ownedCount === "number");
        if (sequence.current === id) extendedPage.current = embedded;
        const counts = embedded
          ? Object.fromEntries(rows.map(item => [item.id, item.ownedCount!]))
          : await getRequestOwnedCounts(result.cards.map(item => item.id));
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
  function showCapacityError() {
    setError(
      free === 0
        ? t("errors.REQUEST_ACTIVE_LIMIT")
        : t("selectionTooLarge", { count: Math.max(0, free - selected.length) })
    );
  }
  function addCards(cards: Card[]) {
    const additions = cards.filter(
      item => !selected.some(draft => draft.card.id === item.id)
    );
    if (selected.length + additions.length > free) {
      showCapacityError();
      return;
    }
    setSelected([
      ...selected,
      ...additions.map(item => ({
        card: item,
        missing:
          missingOnly ||
          ((item as Card & { ownedCount?: number }).ownedCount ??
            ownedCounts[item.id]) === 0,
        price: "",
        key: crypto.randomUUID()
      }))
    ]);
    setError("");
  }
  async function selectAll(filters: Parameters<typeof getCataloguePage>[0]) {
    if (matchingTotal > free) {
      showCapacityError();
      return;
    }
    const controller = new AbortController();
    selecting.current?.abort();
    selecting.current = controller;
    setSelectingAll(true);
    setError("");
    try {
      const cards = await collectRequestCards(
        readCatalogue,
        filters,
        controller.signal,
        extendedPage.current ? MAX_REQUEST_BATCH : 60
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
    if (submitting.current || !selected.length || overLimit) return;
    if (selected.some(item => !isRequestPrice(item.price))) {
      setError(t("errors.INVALID_REQUEST"));
      return;
    }
    submitting.current = true;
    setBusy(true);
    setError("");
    try {
      const quotes = await requestQuotes(selected, autoCancel);
      const issues = selected.filter(item => quotes[item.key]?.issue);
      if (issues.length) {
        setBlocked(issues.map(item => item.key));
        setError(
          issues
            .map(
              item =>
                item.card.name +
                " · " +
                message(new Error(quotes[item.key].issue!))
            )
            .join(" ")
        );
        return;
      }
      await createRequests(selected, autoCancel);
      discardSaved();
      if (initialBinder) setPublished(selected.length);
      setBinder(undefined);
      setPricing(false);
      setOpen(false);
      setSelected([]);
      onChange?.();
    } catch (e) {
      const unavailable =
        e instanceof Error &&
        [
          "REQUEST_NO_UNLOCKED_COPY",
          "REQUEST_ALREADY_OPEN",
          "REQUEST_ALREADY_OWNED"
        ].includes(e.message)
          ? selected.find(item => item.card.id === e.cause)
          : undefined;
      if (unavailable && selected.length > 1) {
        setSelected(selected.filter(item => item !== unavailable));
        setError(
          e instanceof Error && e.message !== "REQUEST_NO_UNLOCKED_COPY"
            ? unavailable.card.name + " · " + message(e)
            : t("errors.unavailableDraft", { cardName: unavailable.card.name })
        );
      } else setError(message(e));
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <CommerceNotice state={commerce} />
      <Button
        variant={initialBinder || card ? "primary" : "secondary"}
        disabled={disabled || commerce !== "allowed"}
        className={
          card
            ? "inline-flex w-full items-center justify-center gap-2"
            : undefined
        }
        onClick={() => {
          if (onPreview) return onPreview();
          setPublished(0);
          setActiveCount(undefined);
          setBlocked([]);
          void findDraft();
          sequence.current++;
          selecting.current?.abort();
          setSelectingAll(false);
          setOwnedCounts({});
          setAutoCancel(true);
          setMissingOnly(!!initialBinder);
          setBinder(initialBinder);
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
        {card && <span aria-hidden="true" className="yk-karas-gem" />}
        {t("create")}
      </Button>
      {published > 0 && (
        <p role="status">
          {t("published", { count: published })}{" "}
          <Link
            className="text-accent-gold underline"
            href="/market/requests?view=mine"
          >
            {t("mine")}
          </Link>
        </p>
      )}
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
            keepDraft();
            setBinder(undefined);
            setPricing(false);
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
              {(pricing || !initialBinder) && (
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
              )}
            </>
          ) : undefined
        }
      >
        {saved && (!selected.length || (!!card && !selected[0].price)) && (
          <div className="yk-draft-banner">
            <strong>{t("savedDraft", { count: saved.items.length })}</strong>
            <button
              type="button"
              className="yk-order-link"
              onClick={() => {
                setSelected(saved.items);
                setBinder(saved.binder);
                setAutoCancel(saved.autoCancel);
                setPricing(saved.pricing || !saved.binder);
                setMissingOnly(saved.missingOnly);
                setSaved(undefined);
                setError("");
              }}
            >
              {t("resumeDraft")}
            </button>
            <button
              type="button"
              className="yk-order-link"
              onClick={discardSaved}
            >
              {t("forgetDraft")}
            </button>
          </div>
        )}
        {pricing && (
          <RequestPricing
            activeCount={activeCount}
            blocked={blocked}
            onRemoveBlocked={() => {
              setSelected(selected.filter(item => !blocked.includes(item.key)));
              setBlocked([]);
              setError("");
            }}
            onRemove={cardId => {
              setSelected(selected.filter(item => item.card.id !== cardId));
              setBlocked([]);
              setError("");
              if (selected.length === 1) {
                discardSaved();
                setPricing(false);
                if (card) setOpen(false);
              }
            }}
            drafts={selected}
            autoCancel={autoCancel}
            onAutoCancel={setAutoCancel}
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
                        disabled={
                          !!requestedPrice(item) ||
                          (missingOnly && ownedCounts[item.id] !== 0)
                        }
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
                          {requestedPrice(item) ||
                          selected.some(draft => draft.card.id === item.id)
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
                        {requestedPrice(item)
                          ? t("alreadyRequested", {
                              amount: requestedPrice(item)!
                            })
                          : ownedCounts[item.id] === undefined
                            ? ownershipError
                              ? t("ownershipUnavailable")
                              : t("checkingOwned")
                            : ownedCounts[item.id] > 0
                              ? t("ownedCopies", {
                                  count: ownedCounts[item.id]
                                })
                              : t("notOwned")}
                      </p>
                    </div>
                  )}
                />
              </fieldset>
            </div>
            <footer className="yk-request-selection-bar">
              {activeCount !== undefined && (
                <p className="yk-request-capacity">
                  {t("capacity", {
                    count: activeCount,
                    limit: MAX_ACTIVE_REQUESTS
                  })}{" "}
                  ·{" "}
                  {t("slotsLeft", {
                    count: Math.max(0, free - selected.length)
                  })}
                </p>
              )}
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
                  disabled={selectingAll || !selected.length || overLimit}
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
              {overLimit ? (
                <p role="alert">
                  {t("tooMany", { count: selected.length - free })}
                </p>
              ) : (
                error && <p role="alert">{error}</p>
              )}
            </footer>
          </div>
        )}
      </Modal>
    </>
  );
}

function RequestGuide() {
  const t = useTranslations("marketRequests.guide");
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="yk-request-info"
        type="button"
        aria-label={t("open")}
        title={t("open")}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <svg
          aria-hidden="true"
          width="21"
          height="21"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 11v6M12 7v.5" strokeWidth="2.5" />
        </svg>
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("title")}
        className="yk-request-guide"
      >
        <div className="yk-request-guide-content">
          <p className="yk-request-guide-example">
            <span className="yk-karas-gem" aria-hidden="true" />
            {t("example")}
          </p>
          <ol>
            {(["choose", "price", "sell"] as const).map((topic, i) => (
              <li key={topic}>
                <span aria-hidden="true">{i + 1}</span>
                <div>
                  <h3>{t(`${topic}.title`)}</h3>
                  <p>{t(`${topic}.body`)}</p>
                </div>
              </li>
            ))}
          </ol>
          {(
            ["availability", "batch", "manage", "refund", "alerts"] as const
          ).map(topic => (
            <details key={topic}>
              <summary tabIndex={0}>{t(`${topic}.title`)}</summary>
              <p>{t(`${topic}.body`)}</p>
            </details>
          ))}
        </div>
      </Modal>
    </>
  );
}

export function CardRequests({
  card,
  onSold,
  onPreview,
  onChange
}: {
  onPreview?: () => void;
  onChange?: () => void;
  onSold?: (copyId: string) => void;
  card: Card & { isEvolved?: boolean; instanceId?: string };
}) {
  const t = useTranslations("marketRequests"),
    message = useRequestError();
  const [status, setStatus] = useState<CardRequestStatus>(),
    [error, setError] = useState("");
  const sequence = useRef(0);
  const refresh = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const next = await getCardRequestStatus(
        card.id,
        card.rarity,
        !!card.shiny,
        !!card.isEvolved
      );
      if (current !== sequence.current) return;
      setStatus(next);
      setError("");
    } catch (e) {
      if (current === sequence.current) setError(message(e));
    }
  }, [card.id, card.rarity, card.shiny, card.isEvolved, message]);
  useEffect(() => {
    if (!onPreview) return startMarketPolling(refresh, 15000);
  }, [refresh, onPreview]);
  const best = status?.best;
  return (
    <section
      className="mt-3 flex w-full flex-wrap gap-2"
      aria-label={t("title")}
    >
      <CreateRequest
        card={card}
        onPreview={onPreview}
        disabled={
          !onPreview &&
          (!status?.eligible || status.requestedPrice != null || !!error)
        }
        onChange={() => {
          void refresh();
          onChange?.();
        }}
      />
      {status &&
        !error &&
        (status.requestedPrice != null ? (
          <p role="status" className="text-sm text-ink-2">
            {t("alreadyRequested", { amount: status.requestedPrice })} ·{" "}
            <Link
              className="text-accent-gold underline"
              href="/market/requests?view=mine"
            >
              {t("mine")}
            </Link>
          </p>
        ) : (
          !status.eligible && (
            <p role="status" className="text-sm text-ink-2">
              {t("noSeller")}
            </p>
          )
        ))}
      {best && (
        <div className="w-full space-y-2">
          <p>{t("best", { amount: best.price })}</p>
          <RequestSale
            key={best.id}
            request={best}
            preferredCopyId={card.instanceId}
            onSold={onSold}
            onChange={() => void refresh()}
          />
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
      key={notice ?? String(mine) + params.get("status")}
      initialStatus={
        params.get("status") === "open"
          ? "open"
          : params.get("status") === "filled"
            ? "filled"
            : ""
      }
      notice={notice}
      mine={mine}
      pageHeading={pageHeading}
    />
  );
}
function RequestAlerts({
  page,
  busy,
  refresh
}: {
  page?: RequestPage;
  busy: boolean;
  refresh: () => Promise<void>;
}) {
  const t = useTranslations("marketRequests");
  const message = useRequestError();
  const [pending, setPending] = useState<{
    sales: boolean;
    purchases: boolean;
  }>();
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<{
    duplicates: boolean;
    price: string;
    filters: AlertFilters;
  }>();
  const [choosing, setChoosing] = useState(false);
  const filters = page?.filters ?? {
    rarities: [],
    excluded: [],
    bestOnly: false,
    outbid: false
  };
  const enabled = pending?.sales ?? page?.notificationsEnabled ?? false;
  const purchases = pending?.purchases ?? filters.outbid;
  const duplicates = page?.duplicatesOnly ?? false;
  const minimum = page?.minimumPrice ?? 10;
  const disabled = !page || busy || pending !== undefined;

  async function save(
    active: boolean,
    onlyDuplicates = duplicates,
    price = minimum,
    next = filters,
    keepEditing = false
  ) {
    setPending({ sales: active, purchases: next.outbid });
    setError("");
    try {
      await setRequestNotifications(active, onlyDuplicates, price, next);
      await refresh();
      if (keepEditing)
        setDraft(
          previous =>
            previous && {
              ...previous,
              filters: { ...previous.filters, outbid: next.outbid }
            }
        );
      else setDraft(undefined);
    } catch (e) {
      setError(message(e));
    } finally {
      setPending(undefined);
    }
  }

  return (
    <>
      <div
        className="yk-order-alerts"
        data-enabled={enabled}
        role="group"
        aria-label={t("alertToggle")}
      >
        <label className="yk-request-switch">
          <NotificationBellIcon size={16} filled={enabled} />
          {t("alertToggle")}
          <input
            type="checkbox"
            aria-label={t("notifications")}
            checked={enabled}
            disabled={disabled}
            onChange={event => void save(event.target.checked)}
          />
        </label>
        {enabled ? (
          <button
            className="yk-alert-summary"
            type="button"
            disabled={disabled}
            aria-expanded={!!draft}
            aria-label={t("alertSettings")}
            onClick={() =>
              setDraft(
                draft
                  ? undefined
                  : { duplicates, price: String(minimum), filters }
              )
            }
          >
            {draft
              ? t("alertSettings")
              : t("alertSummary", {
                  scope: t(duplicates ? "alertDuplicates" : "alertAll"),
                  amount: minimum
                })}
            <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
              <path
                d="m3 6 5 5 5-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
              />
            </svg>
          </button>
        ) : (
          <p>{t("alertOff")}</p>
        )}
        {enabled && draft && (
          <form
            className="yk-alert-form"
            onSubmit={event => {
              event.preventDefault();
              if (!disabled && isRequestPrice(draft.price))
                void save(
                  true,
                  draft.duplicates,
                  Number(draft.price),
                  draft.filters
                );
            }}
          >
            <fieldset disabled={disabled}>
              <legend>{t("alertScope")}</legend>
              <div className="yk-alert-scope">
                {[false, true].map(only => (
                  <button
                    key={String(only)}
                    type="button"
                    aria-pressed={draft.duplicates === only}
                    onClick={() => setDraft({ ...draft, duplicates: only })}
                  >
                    {t(only ? "alertDuplicates" : "alertAll")}
                  </button>
                ))}
              </div>
            </fieldset>
            <label>
              {t("minimum")}
              <span className="yk-alert-price">
                <input
                  inputMode="numeric"
                  disabled={disabled}
                  value={draft.price}
                  aria-invalid={!isRequestPrice(draft.price)}
                  onChange={event => {
                    if (isRequestPriceInput(event.target.value))
                      setDraft({ ...draft, price: event.target.value });
                  }}
                />
                <span className="yk-karas-gem" aria-hidden="true" />
                {t("alertCurrency")}
              </span>
            </label>
            <fieldset disabled={disabled}>
              <legend>{t("alertRarities")}</legend>
              <div className="yk-alert-rarities">
                {["LR", "SSR", "SR", "R", "C"].map(r => {
                  const list = draft.filters.rarities,
                    active = list.includes(r);
                  return (
                    <button
                      key={r}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setDraft({
                          ...draft,
                          filters: {
                            ...draft.filters,
                            rarities: active
                              ? list.filter(i => i !== r)
                              : [...list, r]
                          }
                        })
                      }
                    >
                      {r}
                    </button>
                  );
                })}
              </div>
              {!draft.filters.rarities.length && (
                <small>{t("allRarities")}</small>
              )}
            </fieldset>
            <label className="yk-request-switch">
              {t("bestOnly")}
              <input
                type="checkbox"
                checked={draft.filters.bestOnly}
                disabled={disabled}
                onChange={event =>
                  setDraft({
                    ...draft,
                    filters: {
                      ...draft.filters,
                      bestOnly: event.target.checked
                    }
                  })
                }
              />
            </label>
            <div className="yk-excluded">
              {draft.filters.excluded.map(name => (
                <button
                  type="button"
                  disabled={disabled}
                  key={name}
                  onClick={() =>
                    setDraft({
                      ...draft,
                      filters: {
                        ...draft.filters,
                        excluded: draft.filters.excluded.filter(x => x !== name)
                      }
                    })
                  }
                >
                  {name} ×
                </button>
              ))}
              <button
                type="button"
                className="yk-order-link"
                disabled={disabled || draft.filters.excluded.length >= 100}
                onClick={() => setChoosing(true)}
              >
                + {t("excludeLicense")}
              </button>
            </div>
            {!isRequestPrice(draft.price) && (
              <p role="alert">{t("alertRange")}</p>
            )}
            <Button
              type="submit"
              disabled={
                disabled ||
                !isRequestPrice(draft.price) ||
                (Number(draft.price) === minimum &&
                  draft.duplicates === duplicates &&
                  JSON.stringify(draft.filters) === JSON.stringify(filters))
              }
            >
              {t("save")}
            </Button>
          </form>
        )}
        {choosing && draft && (
          <Modal
            open
            className="yk-request-catalogue-modal"
            title={t("excludeLicense")}
            onClose={() => setChoosing(false)}
          >
            <RequestBinders
              onChoose={value => {
                setDraft({
                  ...draft,
                  filters: {
                    ...draft.filters,
                    excluded: [
                      ...new Set([...draft.filters.excluded, value.license])
                    ]
                  }
                });
                setChoosing(false);
              }}
            />
          </Modal>
        )}
      </div>
      <div
        className="yk-order-alerts"
        data-enabled={purchases}
        role="group"
        aria-label={t("purchaseAlerts")}
      >
        <label className="yk-buyer-alert">
          <span className="yk-request-switch">
            <NotificationBellIcon size={16} filled={purchases} />
            {t("purchaseAlerts")}
            <input
              type="checkbox"
              disabled={disabled}
              checked={purchases}
              aria-label={t("notifyOutbid")}
              onChange={e =>
                void save(
                  enabled,
                  duplicates,
                  minimum,
                  {
                    ...filters,
                    outbid: e.target.checked
                  },
                  true
                )
              }
            />
          </span>
          <span className="yk-buyer-alert-description">
            {t("notifyOutbid")}
          </span>
        </label>
      </div>
      {error && (
        <p className="text-danger" role="alert">
          {error}
        </p>
      )}
    </>
  );
}

const timerListeners = new Set<() => void>();
let tick = 0;
let tickInterval: ReturnType<typeof setInterval> | undefined;
function subscribeClock(listener: () => void) {
  if (!timerListeners.size) {
    tick = Date.now();
    tickInterval = setInterval(() => {
      tick = Date.now();
      timerListeners.forEach(update => update());
    }, 1000);
  }
  timerListeners.add(listener);
  return () => {
    timerListeners.delete(listener);
    if (!timerListeners.size) clearInterval(tickInterval);
  };
}
function RequestTimer({ expiresAt }: { expiresAt: string }) {
  const t = useTranslations("marketRequests");
  const now = useSyncExternalStore(
    subscribeClock,
    () => tick,
    () => 0
  );
  const countdown = remaining(expiresAt, now),
    seconds = countdown.seconds;
  return (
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
  );
}
function MarketRequestsContent({
  initialStatus,
  mine,
  notice,
  pageHeading
}: {
  initialStatus: string;
  mine: boolean;
  notice: string | null;
  pageHeading?: ReactNode;
}) {
  const t = useTranslations("marketRequests"),
    market = useTranslations("market"),
    format = useFormatter(),
    message = useRequestError();
  const commerce = useCommerceAccess();
  const canTrade = commerce === "allowed";
  const [page, setPage] = useState<RequestPage>(),
    [query, setQuery] = useState(""),
    [owned, setOwned] = useState(false),
    [pageNumber, setPageNumber] = useState(0),
    [error, setError] = useState("");
  const [busy, setBusy] = useState(false),
    [now, setNow] = useState(0);
  const [rarities, setRarities] = useState<Rarity[]>([]);
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<"desc" | "asc" | "end" | "popular">("desc");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const sequence = useRef(0);
  const [status, setStatus] = useState(initialStatus),
    [duplicates, setDuplicates] = useState(false);
  const [binder, setBinder] = useState<PaniniAlbumProgress>(),
    [choosing, setChoosing] = useState(false);
  const [edition, setEdition] = useState<MarketRequest["card"]>();
  const [batchMode, setBatchMode] = useState(false);
  const [selected, setSelected] = useState<SelectedRequest[]>([]);
  const [showSelected, setOnlySelected] = useState(false);
  const onlySelected = showSelected && selected.length > 0;
  const [pickedPage, setPickedPage] = useState(0);
  const selectionPage = Math.min(
    pickedPage,
    Math.max(0, Math.ceil(selected.length / 50) - 1)
  );
  const [changes, setChanges] = useState("");
  const describe = useSaleChanges();
  const [search, setSearch] = useState("");
  const reading = useRef<AbortController | null>(null);
  const categories = useRef<string[] | undefined>(undefined);
  const selectedIds = new Set(selected.map(item => item.request.id));
  const hidden =
    selected.length -
    (page?.items.slice(0, 50).filter(r => selectedIds.has(r.id)).length ?? 0);
  const snapshot = useRef(selected);
  useEffect(() => {
    snapshot.current = selected;
  }, [selected]);
  useEffect(() => {
    if (query === search) return;
    const id = setTimeout(
      () => {
        setSearch(query);
        setPageNumber(0);
        setEdition(undefined);
      },
      query ? 300 : 0
    );
    return () => clearTimeout(id);
  }, [query, search]);
  function toggleBatch(enabled: boolean) {
    setOnlySelected(false);
    setChanges("");
    setBatchMode(enabled);
    setPageNumber(0);
    setSelected([]);
    setSuccess("");
    setPage(undefined);
  }
  const payout = selected.reduce((sum, item) => sum + item.request.net, 0);
  const [review, setReview] = useState<Review>();
  const [success, setSuccess] = useState("");
  const filters = useCallback(
    () => ({
      p_query: search,
      p_owned: owned,
      ...(notice && { p_notice: notice }),
      p_mine: mine,
      p_rarity: cardFilterParam(rarities),
      p_category: category,
      p_sort: sort,
      p_options: {
        grouped: !mine && !edition,
        duplicates: duplicates || batchMode,
        status,
        binder: binder ? binderIdentity(binder) : "",
        stable: process.env.NEXT_PUBLIC_STABLE_BINDERS_ENABLED === "true"
      },
      ...(edition && {
        p_card_id: edition.id,
        p_shiny: !!edition.shiny,
        p_evolved: !!edition.isEvolved,
        p_rarity: edition.rarity
      })
    }),
    [
      search,
      owned,
      notice,
      mine,
      rarities,
      category,
      sort,
      batchMode,
      edition,
      duplicates,
      status,
      binder
    ]
  );
  const observed = useRef(new Map<string, string>());
  const opportunityCache = useRef<{
    key: string;
    until: number;
    value: RequestPage["opportunities"];
  } | null>(null);
  const refresh = useCallback(
    async (background = false) => {
      const id = ++sequence.current;
      reading.current?.abort();
      const controller = new AbortController();
      reading.current = controller;
      const args = filters();
      const key = JSON.stringify(args);
      const cached = opportunityCache.current;
      const reuse =
        background && cached?.key === key && cached.until > Date.now();
      const skipOpportunities = batchMode || reuse;
      const skipCategories =
        !!categories.current &&
        !!(search || edition || category || rarities.length || args.p_card_id);
      try {
        const next = await browseRequests(
          {
            ...args,
            p_options: { ...args.p_options, skipCategories, skipOpportunities },
            p_limit: 51,
            p_offset: pageNumber * 50
          },
          controller.signal
        );
        if (id !== sequence.current || controller.signal.aborted) return;
        if (reuse) next.opportunities = cached.value;
        else if (!batchMode)
          opportunityCache.current = {
            key,
            until: Date.now() + 60_000,
            value: next.opportunities
          };
        if (skipCategories) next.categories = categories.current;
        else categories.current = next.categories;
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
          setNow(Date.now());
          setPage(next);
          setError("");
          const prior = snapshot.current;
          if (batchMode && prior.length && !review) {
            const checked = await refreshSales(prior, controller.signal);
            if (
              sequence.current === id &&
              snapshot.current === prior &&
              checked.changes.length
            ) {
              setSelected(checked.items);
              setChanges(
                previous => previous + " " + describe(checked.changes)
              );
            }
          }
        }
      } catch (e) {
        if (!controller.signal.aborted && sequence.current === id)
          setError(message(e));
      }
    },
    [
      filters,
      pageNumber,
      message,
      batchMode,
      review,
      describe,
      search,
      edition,
      category,
      rarities
    ]
  );
  useEffect(() => {
    if (review?.action === "sell") return;
    const stop = startMarketPolling(() => refresh(true), 15000);
    return () => {
      stop();
      reading.current?.abort();
    };
  }, [refresh, review]);
  const expiryCount = page?.items.filter(
    r => Date.parse(r.expiresAt) <= now
  ).length;
  useEffect(() => {
    const current = Date.now();
    const next = Math.min(
      ...(page?.items ?? [])
        .filter(r => r.status === "open")
        .map(r => Date.parse(r.expiresAt))
        .filter(time => time > current)
    );
    if (!Number.isFinite(next)) return;
    const id = setTimeout(() => setNow(Date.now()), next - current + 5);
    return () => clearTimeout(id);
  }, [page, expiryCount]);
  function hideCancelled(ids: string[]) {
    const cancelled = new Set(ids);
    setPage(
      previous =>
        previous && {
          ...previous,
          items: previous.items.filter(item => !cancelled.has(item.id))
        }
    );
    setSelected(previous =>
      previous.filter(item => !cancelled.has(item.request.id))
    );
  }
  async function cancel(id: string) {
    setBusy(true);
    setSuccess("");
    try {
      const status = await cancelRequest(id);
      if (status === "cancelled") {
        hideCancelled([id]);
        setSuccess(t("status.cancelled"));
      }
      await refresh();
      if (status === "filled") setError(t("errors.REQUEST_CLOSED"));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function startReview(action: RequestAction, r?: MarketRequest) {
    setSuccess("");
    if (action === "sell") {
      setBusy(true);
      setError("");
      try {
        reading.current?.abort();
        const checked = await refreshSales(selected);
        const notice = [changes, describe(checked.changes)]
          .filter(Boolean)
          .join(" ");
        setSelected(checked.items);
        setChanges(notice);
        if (!checked.items.length) setOnlySelected(false);
        if (checked.items.length)
          setReview({
            action,
            items: checked.items,
            notice,
            balance: checked.balance
          });
      } catch (e) {
        setError(message(e));
      } finally {
        setBusy(false);
      }
      return;
    }
    setReview({ action, items: r ? [selectRequest(r)] : selected });
  }
  async function selectFiltered() {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      const items: SelectedRequest[] = [];
      const kind = status === "expired" ? "expired" : "open";
      for (let offset = 0; ; offset += MAX_REQUEST_BATCH) {
        const args = filters();
        const result = await browseRequests({
          ...args,
          p_options: {
            ...args.p_options,
            status: kind,
            bulk: true,
            skipCategories: true
          },
          p_limit: MAX_REQUEST_BATCH,
          p_offset: offset
        });
        for (const r of result.items) {
          if (kind === "expired" && !r.renewable) continue;
          if (
            !mine &&
            (r.mine ||
              !r.copies.length ||
              (r.ownedCount ?? r.copies.length) < 2)
          )
            continue;
          if (items.length >= MAX_REQUEST_BATCH)
            throw new Error("REQUEST_BATCH_TOO_LARGE");
          items.push(selectRequest(r));
        }
        if (result.items.length < MAX_REQUEST_BATCH) break;
      }
      if (new Set(items.map(item => item.request.id)).size !== items.length)
        throw new Error("REQUEST_CATALOGUE_CHANGED");
      if (!items.length) setError(t("empty"));
      setChanges("");
      setSelected(items);
    } catch (e) {
      setError(message(e));
    } finally {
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
      <div className="yk-request-tools">
        <div className="yk-request-description">
          <p>{t(batchMode ? "batchHint" : "description")}</p>
          <RequestGuide />
        </div>
        {!mine && !edition && !batchMode && (
          <Button
            className="yk-request-bulk-start"
            onClick={() => toggleBatch(true)}
          >
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinejoin="round"
            >
              <rect x="8" y="3" width="12" height="15" rx="2" />
              <path d="M5 6H4a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h12" />
              <path d="m11 10 2 2 4-4" />
            </svg>
            {t("startBatch")}
          </Button>
        )}
      </div>
      <div className="yk-collection-layout">
        <MarketFilterPanel
          id="request-filters"
          open={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          query={query}
          setQuery={value => {
            setQuery(value);
            setOnlySelected(false);
          }}
          resetDisabled={
            !query &&
            !owned &&
            !duplicates &&
            !status &&
            !binder &&
            !edition &&
            !rarities.length &&
            !category &&
            sort === "desc"
          }
          onReset={() => {
            setQuery("");
            setSearch("");
            setOnlySelected(false);
            setDuplicates(false);
            setStatus("");
            setBinder(undefined);
            setEdition(undefined);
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
              <CreateRequest onChange={() => void refresh()} />
              {!notice && (
                <label className="yk-request-switch">
                  {t("owned")}
                  <input
                    type="checkbox"
                    disabled={batchMode}
                    checked={batchMode || owned}
                    onChange={event => {
                      setOwned(event.target.checked);
                      setPageNumber(0);
                    }}
                  />
                </label>
              )}
              {!mine && (
                <label className="yk-request-switch">
                  {t("duplicates")}
                  <input
                    type="checkbox"
                    disabled={batchMode}
                    checked={batchMode || duplicates}
                    onChange={event => {
                      setDuplicates(event.target.checked);
                      setPageNumber(0);
                    }}
                  />
                </label>
              )}
              <RequestAlerts page={page} busy={busy} refresh={refresh} />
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
          {(mine || batchMode) && <CommerceNotice state={commerce} />}
          {mine && page?.summary && (
            <div className="yk-order-dashboard">
              <strong>
                {t("reservedNow", { amount: page.summary.reserved })}
              </strong>
              <span className="yk-request-capacity">
                {t("capacity", {
                  count: page.summary.open,
                  limit: MAX_ACTIVE_REQUESTS
                })}
              </span>
              {page.summary.byRarity && (
                <details className="yk-reserve-breakdown">
                  <summary>{t("byRarityReserved")}</summary>
                  {Object.entries(page.summary.byRarity).map(
                    ([rarity, amount]) => (
                      <p key={rarity}>
                        {rarity} · {format.number(amount)} {t("alertCurrency")}
                      </p>
                    )
                  )}
                </details>
              )}
              {(["open", "filled", "expired"] as const).map(key => (
                <button
                  type="button"
                  aria-pressed={status === key}
                  key={key}
                  onClick={() => {
                    setStatus(status === key ? "" : key);
                    setPageNumber(0);
                    setSelected([]);
                  }}
                >
                  {t("dashboard." + key)} <b>{page.summary![key]}</b>
                </button>
              ))}
              <button type="button" onClick={() => setChoosing(true)}>
                {binder?.license ?? t("byBinder")}
              </button>
              {binder && (
                <button
                  type="button"
                  aria-label={t("allBinders")}
                  onClick={() => {
                    setBinder(undefined);
                    setPageNumber(0);
                    setSelected([]);
                  }}
                >
                  ×
                </button>
              )}
            </div>
          )}
          {choosing && (
            <Modal
              open
              className="yk-request-catalogue-modal"
              title={t("byBinder")}
              onClose={() => setChoosing(false)}
            >
              <RequestBinders
                onChoose={value => {
                  setBinder(value);
                  setChoosing(false);
                  setPageNumber(0);
                  setSelected([]);
                }}
              />
            </Modal>
          )}
          {edition && (
            <div className="yk-order-line">
              <button
                type="button"
                className="yk-order-link"
                onClick={() => {
                  setEdition(undefined);
                  setPageNumber(0);
                  setPage(undefined);
                }}
              >
                ← {t("seeAllRequests")}
              </button>
              <strong>
                {edition.name} · {edition.rarity}
              </strong>
            </div>
          )}
          {success && <p role="status">{success}</p>}
          {!mine && !batchMode && !edition && !!page?.opportunities?.count && (
            <p className="yk-opportunities">
              {t("opportunities", page.opportunities)}
            </p>
          )}
          {batchMode && changes && (
            <p className="yk-sale-notice" role="status">
              {changes}
            </p>
          )}
          {batchMode && (
            <div className="yk-duplicate-tools">
              <div className="yk-duplicate-tools-head">
                <h3>{t("startBatch")}</h3>
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => toggleBatch(false)}
                >
                  <svg
                    aria-hidden="true"
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M7 2H3a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h4M6 8h8m-3-3 3 3-3 3" />
                  </svg>
                  {t("exitBatch")}
                </Button>
              </div>
              {!onlySelected && !!page?.items.length && (
                <Button
                  className="yk-duplicate-select"
                  disabled={busy}
                  title={t("selectDuplicates")}
                  aria-label={t("selectDuplicates")}
                  onClick={() => void selectFiltered()}
                >
                  <svg
                    aria-hidden="true"
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <rect x="1.5" y="1.5" width="13" height="13" rx="3" />
                    <path d="m4.5 8 2.4 2.5L12 5.4" />
                  </svg>
                  <span className="hidden sm:inline">
                    {t("selectDuplicates")}
                  </span>
                  <span className="sm:hidden">{t("selectAllShort")}</span>
                </Button>
              )}
              {selected.length > 0 && (
                <Button
                  disabled={busy}
                  variant="secondary"
                  aria-pressed={onlySelected}
                  onClick={() => {
                    setPickedPage(0);
                    setOnlySelected(!onlySelected);
                  }}
                >
                  {t(onlySelected ? "seeAllRequests" : "showSelection")}
                </Button>
              )}
              {selected.length > 0 && (
                <Button
                  variant="secondary"
                  disabled={busy}
                  onClick={() => {
                    setSelected([]);
                    setOnlySelected(false);
                    setChanges("");
                  }}
                >
                  <svg
                    aria-hidden="true"
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  >
                    <path d="m4 4 8 8m0-8-8 8" />
                  </svg>
                  {t("clearSelection")}
                </Button>
              )}
            </div>
          )}
          {batchMode && (!!page?.items.length || selected.length > 0) && (
            <div className="yk-order-batch yk-duplicate-summary">
              <div role="status">
                <span>
                  {t("selectionCount", { count: selected.length })}
                  {!onlySelected &&
                    hidden > 0 &&
                    " · " + t("notShown", { count: hidden })}
                </span>
                <strong>{t("payout", { amount: payout })}</strong>
              </div>
              <Button
                disabled={busy || !canTrade || !selected.length}
                onClick={() => startReview("sell")}
              >
                {t("reviewSale")}
              </Button>
            </div>
          )}
          {mine &&
            (selected.length > 0 ||
              (!!page?.items.length &&
                (!status || status === "open" || status === "expired"))) && (
              <div className="yk-order-batch">
                {(!status || status === "open" || status === "expired") && (
                  <button
                    className="yk-order-link"
                    type="button"
                    disabled={busy}
                    onClick={() => void selectFiltered()}
                  >
                    {t(status === "expired" ? "selectExpired" : "selectActive")}
                  </button>
                )}
                {selected.length > 0 && (
                  <>
                    <strong>
                      {t("selectionCount", { count: selected.length })}
                    </strong>
                    <button
                      type="button"
                      className="yk-order-link"
                      onClick={() => setSelected([])}
                    >
                      {t("clearSelection")}
                    </button>
                    {(selected[0].request.status === "expired"
                      ? (["renew"] as const)
                      : (["edit", "cancel"] as const)
                    ).map(action => (
                      <Button
                        key={action}
                        disabled={busy || (action !== "cancel" && !canTrade)}
                        onClick={() => startReview(action)}
                      >
                        {t("actions." + action)}
                      </Button>
                    ))}
                  </>
                )}
              </div>
            )}
          {review && (review.action === "cancel" || canTrade) && (
            <RequestReview
              review={review}
              activeCount={page?.summary?.open}
              message={message}
              onClose={items => {
                if (review.action === "sell") {
                  setSelected(items);
                  if (!items.length) {
                    setOnlySelected(false);
                    setChanges("");
                  }
                }
                setReview(undefined);
              }}
              onDone={count => {
                setReview(undefined);
                if (review.action === "cancel")
                  hideCancelled(review.items.map(item => item.request.id));
                if (batchMode) toggleBatch(false);
                else {
                  setSelected([]);
                  setPageNumber(0);
                  void refresh();
                }
                setSuccess(t("success." + review.action, { count }));
              }}
            />
          )}
          {!page && !error && <p role="status">{t("loading")}</p>}
          {!onlySelected && page?.items.length === 0 && (
            <p>
              {t(
                batchMode
                  ? "noDuplicates"
                  : notice &&
                      !query &&
                      !rarities.length &&
                      !category &&
                      !pageNumber
                    ? "noSellerOffers"
                    : "empty"
              )}
            </p>
          )}
          <ul className="yk-card-grid yk-market-list yk-request-list">
            {(onlySelected
              ? selected
                  .slice(selectionPage * 50, selectionPage * 50 + 50)
                  .map(item => item.request)
              : page?.items.slice(0, 50)
            )?.map(r => {
              const active =
                r.status === "open" && (!now || Date.parse(r.expiresAt) > now);
              const selectable = mine
                ? active || r.renewable
                : active &&
                  !r.mine &&
                  r.copies.length > 0 &&
                  (r.ownedCount ?? r.copies.length) > 1;
              const checked = selectedIds.has(r.id);
              return (
                <li
                  key={r.id}
                  className="yk-market-tile yk-request-tile"
                  data-picking={batchMode || undefined}
                  data-picked={(batchMode && checked) || undefined}
                >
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
                      <span
                        className="yk-request-buyer-name"
                        title={r.buyer.pseudo}
                      >
                        <StyledPlayerName
                          name={r.buyer.pseudo}
                          playerId={r.buyerId}
                          cosmetics={r.buyer.profileStyle}
                        />
                      </span>
                    </Link>
                    {r.mine && r.status === "expired" && !r.renewable && (
                      <p className="text-xs text-ink-3">{t("cannotRenew")}</p>
                    )}
                    {mine &&
                      active &&
                      !!r.competing &&
                      r.competing > r.price && (
                        <p className="yk-quote">
                          {t("outbid", { amount: r.competing })}
                        </p>
                      )}
                    {r.paused && (
                      <span className="text-xs text-accent-gold">
                        {t("paused")}
                      </span>
                    )}
                    {r.copies.length > 0 && !batchMode && (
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
                        <RequestTimer expiresAt={r.expiresAt} />
                      ) : (
                        <StatusPill tone="neutral">
                          {t(
                            `status.${r.refundPending ? "expiredPending" : r.status === "open" ? "expired" : r.status}`
                          )}
                        </StatusPill>
                      )}
                      <Karas amount={r.price} className="yk-market-price" />
                    </div>
                    {selectable && (mine || batchMode) && (
                      <label className="yk-order-pick">
                        <input
                          type="checkbox"
                          checked={checked}
                          aria-label={
                            mine
                              ? undefined
                              : t("pickCopy", { name: r.card.name })
                          }
                          disabled={
                            busy ||
                            (!checked &&
                              (selected.length >= MAX_REQUEST_BATCH ||
                                (!!selected.length &&
                                  selected[0].request.status !== r.status)))
                          }
                          onChange={() => {
                            setSuccess("");
                            if (selected.length === 1 && checked)
                              setOnlySelected(false);
                            setSelected(
                              checked
                                ? selected.filter(
                                    item => item.request.id !== r.id
                                  )
                                : [...selected, selectRequest(r)]
                            );
                          }}
                        />
                        {t(batchMode && checked ? "picked" : "selectOrder")}
                      </label>
                    )}
                    {r.mine && (active || r.renewable) && (
                      <button
                        type="button"
                        disabled={busy || !canTrade}
                        className="yk-order-link"
                        onClick={() =>
                          startReview(active ? "edit" : "renew", r)
                        }
                      >
                        {t(active ? "actions.edit" : "actions.renew")}
                      </button>
                    )}
                    {active &&
                      !batchMode &&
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
                          balance={page?.balance}
                          onChange={() => void refresh()}
                        />
                      ) : (
                        <p className="text-sm">{t("noCopy")}</p>
                      ))}
                    {!mine && !batchMode && !edition && (r.demand ?? 1) > 1 && (
                      <button
                        type="button"
                        className="yk-order-link yk-request-compare"
                        onClick={() => {
                          setEdition(r.card);
                          setPageNumber(0);
                          setPage(undefined);
                        }}
                      >
                        {t("allOffers", { count: r.demand! })}
                      </button>
                    )}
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
            {onlySelected && selectionPage > 0 && (
              <Button
                variant="secondary"
                onClick={() => setPickedPage(selectionPage - 1)}
              >
                {t("previous")}
              </Button>
            )}
            {onlySelected && selected.length > (selectionPage + 1) * 50 && (
              <Button
                variant="secondary"
                onClick={() => setPickedPage(selectionPage + 1)}
              >
                {t("more")}
              </Button>
            )}
            {!onlySelected && pageNumber > 0 && (
              <Button
                variant="secondary"
                onClick={() => setPageNumber(n => n - 1)}
              >
                {t("previous")}
              </Button>
            )}
            {!onlySelected && page && page.items.length > 50 && (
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
