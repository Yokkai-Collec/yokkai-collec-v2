"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Button, Field, Karas, Pagination, Modal } from "@/components/ui";
import { CardShell } from "@/components/card-shell";
import { YokaiCard } from "@/components/yokai-card";
import {
  requestQuotes,
  cardSales,
  type PricePoint,
  type RequestDraft
} from "@/lib/data/market-requests";
import {
  MAX_ACTIVE_REQUESTS,
  isRequestPrice,
  isRequestPriceInput
} from "@/lib/ui/market-request-drafts";
import { matchesCardSearch } from "@/lib/ui/card-search";
import { getGameInfo } from "@/lib/data/cards";
import { subscribePlayerSnapshotInvalidation } from "@/lib/data/player-state";
import { startVisiblePolling } from "@/lib/ui/visible-polling";

function PriceField({
  label,
  ariaLabel,
  value,
  onChange,
  disabled,
  className,
  onFocus,
  onBlur,
  onKeyDown
}: {
  label: string;
  ariaLabel?: string;
  value: string;
  onChange: (price: string) => void;
  disabled: boolean;
  className?: string;
  onFocus?: () => void;
  onBlur?: () => void;
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>;
}) {
  const t = useTranslations("marketRequests");
  return (
    <Field
      label={label}
      aria-label={ariaLabel}
      placeholder={t("pricePlaceholder")}
      suffix="Karas"
      type="text"
      inputMode="numeric"
      pattern="[0-9]*"
      maxLength={10}
      autoComplete="off"
      value={value}
      disabled={disabled}
      className={className}
      onFocus={onFocus}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      error={
        value && !isRequestPrice(value)
          ? t("errors.INVALID_REQUEST")
          : undefined
      }
      onChange={event => {
        if (isRequestPriceInput(event.target.value))
          onChange(event.target.value);
      }}
    />
  );
}

function BudgetAmount({
  label,
  description,
  amount,
  className = ""
}: {
  label: string;
  description: string;
  amount: number;
  className?: string;
}) {
  return (
    <div
      className={`yk-request-budget-item ${className}`}
      role="group"
      aria-label={description}
    >
      <span aria-hidden="true">{label}</span>
      <span aria-hidden="true">
        <Karas amount={amount} />
      </span>
    </div>
  );
}

function PriceHistory({ card }: { card: RequestDraft["card"] }) {
  const t = useTranslations("marketRequests"),
    format = useFormatter();
  const [open, setOpen] = useState(false);
  const [sales, setSales] = useState<PricePoint[] | null>();
  return (
    <>
      <button
        type="button"
        className="yk-order-link"
        onClick={() => {
          setOpen(true);
          setSales(undefined);
          void cardSales(card).then(setSales, () => setSales(null));
        }}
      >
        {t("history")}
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={t("history") + " · " + card.name}
      >
        {sales?.length ? (
          <ul>
            {sales.map((sale, index) => (
              <li className="yk-order-line" key={index}>
                <time>{format.dateTime(new Date(sale.date))}</time>
                <span>{t(sale.request ? "requestSale" : "auctionSale")}</span>
                <Karas amount={sale.amount} />
              </li>
            ))}
          </ul>
        ) : (
          <p role="status">
            {t(
              sales === null ? "errors.generic" : sales ? "noSales" : "loading"
            )}
          </p>
        )}
      </Modal>
    </>
  );
}
function RarityPrices({
  drafts,
  busy,
  onChange
}: {
  drafts: RequestDraft[];
  busy: boolean;
  onChange: (items: RequestDraft[]) => void;
}) {
  const t = useTranslations("marketRequests");
  const [prices, setPrices] = useState<Record<string, string>>({});
  return (
    <details className="yk-order-rarities">
      <summary>{t("byRarity")}</summary>
      <div>
        {[...new Set(drafts.map(d => d.card.rarity))].map(rarity => {
          const group = drafts.filter(d => d.card.rarity === rarity);
          const price = prices[rarity] ?? "";
          const valid = isRequestPrice(price);
          const amount = valid
            ? Number(price) * group.length
            : group.reduce(
                (sum, d) =>
                  sum + (isRequestPrice(d.price) ? Number(d.price) : 0),
                0
              );
          return (
            <div key={rarity}>
              <PriceField
                label={rarity + " × " + group.length}
                value={price}
                onKeyDown={event => {
                  if (event.key === "Enter") event.preventDefault();
                }}
                onChange={value => setPrices({ ...prices, [rarity]: value })}
                disabled={busy}
              />
              <span>{t(valid ? "previewAmount" : "subtotal", { amount })}</span>
              <Button
                variant="secondary"
                disabled={busy || !valid}
                onClick={() => {
                  onChange(
                    drafts.map(d =>
                      d.card.rarity === rarity && d.price !== price
                        ? { ...d, price, key: crypto.randomUUID() }
                        : d
                    )
                  );
                  setPrices({ ...prices, [rarity]: "" });
                }}
              >
                {t("applyRarity", { rarity })}
              </Button>
            </div>
          );
        })}
      </div>
    </details>
  );
}
export function RequestPricing({
  activeCount,
  blocked,
  onRemoveBlocked,
  onRemove,
  autoCancel,
  onAutoCancel,
  drafts,
  onChange,
  busy,
  error,
  onSubmit
}: {
  activeCount?: number;
  blocked: string[];
  onRemoveBlocked: () => void;
  onRemove: (cardId: string) => void;
  autoCancel: boolean;
  onAutoCancel: (value: boolean) => void;
  drafts: RequestDraft[];
  onChange: (drafts: RequestDraft[]) => void;
  busy: boolean;
  error: string;
  onSubmit: (event: React.FormEvent) => void;
}) {
  const t = useTranslations("marketRequests");
  const excess =
    drafts.length - Math.max(0, MAX_ACTIVE_REQUESTS - (activeCount ?? 0));
  const [common, setCommon] = useState("");
  const [offers, setOffers] = useState<Record<string, number | null>>({});
  const currentDrafts = useRef(drafts);
  useEffect(() => {
    currentDrafts.current = drafts;
  }, [drafts]);
  const ids = drafts.map(d => d.card.id).join(",");
  useEffect(() => {
    let controller: AbortController | undefined;
    const stop = startVisiblePolling(() => {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      const rows = currentDrafts.current;
      void requestQuotes(rows, false, request.signal).then(
        result => {
          if (!request.signal.aborted)
            setOffers(
              Object.fromEntries(
                rows.map(item => [item.card.id, result[item.key]?.best ?? null])
              )
            );
        },
        () => {
          if (!request.signal.aborted) setOffers({});
        }
      );
    }, 30000);
    return () => {
      stop();
      controller?.abort();
    };
  }, [ids]);
  const [query, setQuery] = useState("");
  const [missingOnly, setMissingOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(24);
  const [editing, setEditing] = useState<string>();
  const [balance, setBalance] = useState<number>();
  const [balanceError, setBalanceError] = useState(false);
  const [balanceAttempt, setBalanceAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    let request = 0;
    const refresh = async () => {
      const current = ++request;
      try {
        const info = await getGameInfo();
        if (!Number.isSafeInteger(info.karasBalance) || info.karasBalance < 0)
          throw new Error("INVALID_BALANCE");
        if (active && current === request) {
          setBalance(info.karasBalance);
          setBalanceError(false);
        }
      } catch {
        if (active && current === request) {
          setBalance(undefined);
          setBalanceError(true);
        }
      }
    };
    const stop = startVisiblePolling(() => void refresh(), 60_000);
    const unsubscribe = subscribePlayerSnapshotInvalidation(scopes => {
      if (scopes.includes("balance")) void refresh();
    });
    return () => {
      active = false;
      stop();
      unsubscribe();
    };
  }, [balanceAttempt]);
  const listId = useId();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const grid = list.current;
    if (!grid || drafts.length < 2) return;
    const measure = () => {
      const columns = getComputedStyle(grid)
        .gridTemplateColumns.split(" ")
        .filter(Boolean).length;
      const next = Math.ceil(24 / Math.max(1, columns)) * Math.max(1, columns);
      if (next !== pageSize) {
        setPageSize(next);
        setPage(1);
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    const frame = requestAnimationFrame(measure);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", measure);
    };
  }, [drafts.length, pageSize]);
  const ready = drafts.filter(item => isRequestPrice(item.price));
  const total = ready.reduce((sum, item) => sum + Number(item.price), 0);
  const remaining = balance === undefined ? undefined : balance - total;
  const overBudget = remaining !== undefined && remaining < 0;
  const filtered = drafts.filter(
    item =>
      (!missingOnly ||
        !isRequestPrice(item.price) ||
        editing === item.card.id) &&
      matchesCardSearch(query, [item.card.name, item.card.anime])
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const activePage = Math.min(page, pageCount);
  function apply(emptyOnly: boolean) {
    if (!isRequestPrice(common)) return;
    onChange(
      drafts.map(item =>
        (!emptyOnly || !item.price) && item.price !== common
          ? { ...item, price: common, key: crypto.randomUUID() }
          : item
      )
    );
    setPage(1);
  }
  return (
    <form
      className="yk-request-pricing-form"
      onSubmit={event => {
        if (overBudget) event.preventDefault();
        else onSubmit(event);
      }}
    >
      <div className="yk-request-pricing-content">
        {drafts.length > 1 && (
          <div className="yk-request-pricing-tools">
            <div className="yk-request-price-tools">
              <PriceField
                label={t("commonPrice")}
                className="yk-request-common-price"
                value={common}
                onKeyDown={event => {
                  if (event.key === "Enter") event.preventDefault();
                }}
                onChange={setCommon}
                disabled={busy}
              />
              <Button
                variant="secondary"
                disabled={busy || !isRequestPrice(common)}
                onClick={() => apply(true)}
              >
                {t("applyEmptyPrices")}
              </Button>
              <Button
                variant="secondary"
                disabled={busy || !isRequestPrice(common)}
                onClick={() => apply(false)}
              >
                {t("applyAllPrices")}
              </Button>
            </div>
            <div className="yk-request-price-search">
              <div className="yk-request-selection-search">
                <Field
                  label={t("searchSelection")}
                  type="search"
                  onKeyDown={event => {
                    if (event.key === "Enter") event.preventDefault();
                  }}
                  placeholder={t("searchSelectionPlaceholder")}
                  value={query}
                  disabled={busy}
                  onChange={event => {
                    setQuery(event.target.value);
                    setPage(1);
                  }}
                />
                <svg
                  className="yk-request-price-search-icon"
                  aria-hidden="true"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <circle cx="10.5" cy="10.5" r="6.5" />
                  <path d="m16 16 4 4" />
                </svg>
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={missingOnly}
                  disabled={busy}
                  onChange={event => {
                    setMissingOnly(event.target.checked);
                    setPage(1);
                  }}
                />
                {t("missingPricesOnly")}
              </label>
            </div>
          </div>
        )}
        <div className="yk-order-options">
          {drafts.length > 1 && (
            <RarityPrices drafts={drafts} busy={busy} onChange={onChange} />
          )}
          <label>
            <input
              type="checkbox"
              checked={autoCancel}
              disabled={busy}
              onChange={event => onAutoCancel(event.target.checked)}
            />
            {t("autoCancel")}
          </label>
        </div>
        <div
          id={listId}
          ref={list}
          className={`yk-request-price-list${drafts.length > 1 ? " yk-request-price-grid" : ""}`}
          aria-label={t("selectedCards")}
        >
          {filtered
            .slice((activePage - 1) * pageSize, activePage * pageSize)
            .map((item, index) => (
              <div
                key={item.card.id}
                className={
                  drafts.length === 1
                    ? "yk-request-sale-layout"
                    : "yk-request-price-row"
                }
              >
                <div className="yk-request-sale-art relative">
                  <CardShell interactive={false}>
                    <YokaiCard
                      {...item.card}
                      animated={false}
                      imageSizes="280px"
                    />
                  </CardShell>
                  <button
                    type="button"
                    className="yk-request-remove-card"
                    aria-label={t("removeCard", { name: item.card.name })}
                    title={t("removeCard", { name: item.card.name })}
                    disabled={busy}
                    onClick={() => onRemove(item.card.id)}
                  >
                    <svg
                      aria-hidden="true"
                      width="20"
                      height="20"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="m6 6 12 12M18 6 6 18" />
                    </svg>
                  </button>
                </div>
                <div className="yk-request-price-fields">
                  <p className="yk-request-price-card-caption">
                    <strong>{item.card.name}</strong>
                    <span>
                      {item.card.anime && `${item.card.anime} · `}
                      {item.card.rarity}
                      {item.card.shiny ? " ✧" : ""}
                      {item.card.isEvolved ? " Evolved" : ""}
                    </span>
                  </p>
                  {offers[item.card.id] !== undefined && (
                    <p className="yk-quote">
                      {offers[item.card.id] === null
                        ? t("noCompetition")
                        : t("competing", { amount: offers[item.card.id]! })}
                      {offers[item.card.id] != null &&
                        isRequestPrice(item.price) && (
                          <span>
                            {" "}
                            ·{" "}
                            {t(
                              Number(item.price) > offers[item.card.id]!
                                ? "above"
                                : Number(item.price) < offers[item.card.id]!
                                  ? "below"
                                  : "equal"
                            )}
                          </span>
                        )}
                    </p>
                  )}
                  <PriceHistory card={item.card} />
                  <PriceField
                    className="yk-request-individual-price"
                    label={t("price")}
                    ariaLabel={t("priceFor", { name: item.card.name })}
                    value={item.price}
                    disabled={busy}
                    onKeyDown={event => {
                      if (
                        event.key !== "Enter" ||
                        event.nativeEvent.isComposing
                      )
                        return;
                      event.preventDefault();
                      const next =
                        list.current?.querySelectorAll("input")[index + 1];
                      if (next) next.focus();
                      else event.currentTarget.blur();
                    }}
                    onFocus={() => setEditing(item.card.id)}
                    onBlur={() => setEditing(undefined)}
                    onChange={price =>
                      onChange(
                        drafts.map(draft =>
                          draft.card.id === item.card.id
                            ? { ...draft, price, key: crypto.randomUUID() }
                            : draft
                        )
                      )
                    }
                  />
                </div>
              </div>
            ))}
          {!filtered.length && <p role="status">{t("noSelectedMatch")}</p>}
        </div>
        <Pagination
          page={activePage}
          pageCount={pageCount}
          scrollTargetId={listId}
          onPageChange={number => {
            setPage(number);
            list.current?.scrollIntoView({ block: "start" });
          }}
        />
      </div>
      <footer
        className="yk-request-pricing-footer"
        data-over-budget={overBudget}
      >
        {!!blocked.length && blocked.length < drafts.length && (
          <button
            type="button"
            className="yk-order-link"
            onClick={onRemoveBlocked}
          >
            {t("removeBlocked", { count: blocked.length })}
          </button>
        )}
        <p className="yk-request-reservation">
          {activeCount != null && (
            <strong className="yk-request-capacity">
              {t("capacity", {
                count: activeCount,
                limit: MAX_ACTIVE_REQUESTS
              })}{" "}
              ·{" "}
            </strong>
          )}
          {t("reservation")}
        </p>
        <div
          className="yk-request-budget"
          aria-live="polite"
          aria-atomic="true"
        >
          {balance !== undefined && (
            <BudgetAmount
              label={t("balanceLabel")}
              description={t("availableBalance", { amount: balance })}
              amount={balance}
            />
          )}
          <BudgetAmount
            className="yk-request-total"
            label={t("reserveLabel")}
            description={t("total", { amount: total })}
            amount={total}
          />
          {remaining !== undefined ? (
            <BudgetAmount
              label={t(overBudget ? "shortfallLabel" : "remainingLabel")}
              description={t(overBudget ? "overBudget" : "remainingBudget", {
                amount: Math.abs(remaining)
              })}
              amount={Math.abs(remaining)}
              className={overBudget ? "is-over-budget" : ""}
            />
          ) : (
            <div className="yk-request-balance-error">
              <span>
                {t(balanceError ? "balanceUnavailable" : "loadingBalance")}
              </span>
              {balanceError && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    setBalanceError(false);
                    setBalanceAttempt(value => value + 1);
                  }}
                >
                  {t("retryBalance")}
                </Button>
              )}
            </div>
          )}
        </div>
        {excess > 0 ? (
          <p role="alert">
            {t(
              activeCount != null && activeCount >= MAX_ACTIVE_REQUESTS
                ? "errors.REQUEST_ACTIVE_LIMIT"
                : "tooMany",
              { count: excess }
            )}
          </p>
        ) : (
          error && <p role="alert">{error}</p>
        )}
        <div className="yk-request-price-actions">
          {drafts.length > 1 && (
            <span className="yk-request-price-summary" role="status">
              {t("pricesReady", { ready: ready.length, count: drafts.length })}
            </span>
          )}
          <Button
            type="submit"
            className="yk-request-publish ml-auto"
            aria-label={
              busy ? t("working") : t("publishMany", { count: drafts.length })
            }
            disabled={
              busy ||
              excess > 0 ||
              overBudget ||
              !drafts.length ||
              ready.length !== drafts.length
            }
          >
            {busy ? t("working") : t("publishShort")}
          </Button>
        </div>
      </footer>
    </form>
  );
}
