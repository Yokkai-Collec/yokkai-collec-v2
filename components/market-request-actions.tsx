"use client";
import { MasterWarning } from "@/components/trade-card-effects";
import Image from "next/image";
import { cardRarityLabel } from "@/lib/ui/card-rarity-label";
import { useState, useRef, useCallback, useEffect } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Button, Field, Karas, Modal } from "@/components/ui";
import {
  applyRequestAction,
  refreshSales,
  type RequestAction,
  type SelectedRequest,
  type MarketRequest
} from "@/lib/data/market-requests";
import {
  MAX_ACTIVE_REQUESTS,
  defaultSaleCopy,
  mysterySaleIds,
  isRequestPrice,
  isRequestPriceInput
} from "@/lib/ui/market-request-drafts";

export type Review = {
  action: RequestAction;
  items: SelectedRequest[];
  balance?: number;
  notice?: string;
};
export function CopySummary({ request: r }: { request: MarketRequest }) {
  const t = useTranslations("marketRequests");
  return (
    <p className="yk-copy-summary">
      {t("copiesLeft", {
        count: Math.max(0, (r.ownedCount ?? r.copies.length) - 1)
      })}
      {!!r.lockedCount && <> · {t("lockedCount", { count: r.lockedCount })}</>}
    </p>
  );
}
export function useSaleChanges() {
  const t = useTranslations("marketRequests");
  return useCallback(
    (changes: Awaited<ReturnType<typeof refreshSales>>["changes"]) =>
      changes
        .map(c =>
          c.price === undefined
            ? t("removedSale", { name: c.name })
            : t("changedSale", { name: c.name, old: c.old, price: c.price })
        )
        .join(" "),
    [t]
  );
}
export function selectRequest(request: MarketRequest): SelectedRequest {
  return {
    request,
    key: crypto.randomUUID(),
    copyId: defaultSaleCopy([...request.copies].reverse())
  };
}

export function useMysterySale(ids: string[], busy: boolean) {
  const t = useTranslations("marketRequests");
  const [accepted, setAccepted] = useState("");
  const key = ids.join(",");
  const blocked = !!key && accepted !== key;
  return {
    blocked,
    confirmed: blocked ? [] : ids,
    reset: () => setAccepted(""),
    warning: ids.length > 0 && (
      <label className="yk-request-warning">
        <input
          type="checkbox"
          disabled={busy}
          checked={!blocked}
          onChange={event => setAccepted(event.target.checked ? key : "")}
        />
        {t("confirmMysterySale", { count: ids.length })}
      </label>
    )
  };
}

function DuplicateSaleList({
  items,
  busy,
  onRemove,
  onChoose
}: {
  items: SelectedRequest[];
  busy: boolean;
  onRemove: (index: number) => void;
  onChoose: (index: number, copyId: string) => void;
}) {
  const t = useTranslations("marketRequests");
  const format = useFormatter();
  return (
    <>
      <p className="yk-sale-keep">
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
          strokeLinecap="round"
        >
          <path d="M12 2 3.5 5.5V11c0 5.3 4.1 9 8.5 11 4.4-2 8.5-5.7 8.5-11V5.5L12 2Z" />
          <path d="m8 12 2.7 2.7 5.3-5.4" />
        </svg>
        {t("duplicatesWarning")}
      </p>
      <div className="yk-sale-columns">
        <strong>{t("selectionCount", { count: items.length })}</strong>
        <span>{t("saleCopy")}</span>
        <span>{t("saleGain")}</span>
      </div>
      <ul className="yk-order-review">
        {items.map(({ request: r, copyId }, index) => {
          const card = r.card;
          const copyLabel = (i: number) =>
            t("saleCopyDate", {
              index: i + 1,
              date: format.dateTime(new Date(r.copies[i].obtainedAt))
            }) + (r.copies[i].isMystery ? " · " + t("mysteryCopy") : "");
          return (
            <li className="yk-sale-row" key={r.id}>
              <div className="yk-sale-card">
                <span
                  className="yk-sale-thumb"
                  aria-hidden="true"
                  style={{
                    borderColor: `var(--color-rarity-${card.rarity.toLowerCase()})`
                  }}
                >
                  {card.rarity}
                  {card.image && (
                    <Image
                      src={card.image}
                      width={48}
                      height={67}
                      alt=""
                      unoptimized={!card.image.startsWith("/")}
                      onError={event => {
                        event.currentTarget.hidden = true;
                      }}
                    />
                  )}
                </span>
                <div>
                  <strong>{card.name}</strong>
                  <p>
                    {card.anime && card.anime + " · "}
                    {cardRarityLabel(card.rarity, card.shiny, card.isEvolved)}
                  </p>
                  <CopySummary request={r} />
                  <p>
                    {t("saleBuyer")} · <span>{r.buyer.pseudo}</span>
                  </p>
                </div>
              </div>
              <div className="yk-sale-choice">
                <span>{t("saleCopy")}</span>
                {r.copies.length === 1 ? (
                  <span>{copyLabel(0)}</span>
                ) : (
                  <select
                    className="yk-field-control"
                    aria-label={t("chooseCopy") + " · " + card.name}
                    value={copyId}
                    disabled={busy}
                    onChange={event => onChoose(index, event.target.value)}
                  >
                    {r.copies.map((copy, i) => (
                      <option key={copy.id} value={copy.id}>
                        {copyLabel(i)}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="yk-sale-cost">
                <Karas amount={r.price} />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onRemove(index)}
                  aria-label={t("removeNamed", { name: card.name })}
                >
                  {t("removeSale")}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function RequestReview({
  activeCount,
  review,
  onClose,
  onDone,
  message
}: {
  activeCount?: number;
  review: Review;
  onClose: (items: SelectedRequest[]) => void;
  onDone: (count: number) => void;
  message: (e: unknown) => string;
}) {
  const { action } = review;
  const t = useTranslations("marketRequests");
  const [items, setItems] = useState(review.items);
  const describe = useSaleChanges();
  const [notice, setNotice] = useState(review.notice);
  const [balance, setBalance] = useState(review.balance);
  const [accepted, setAccepted] = useState(false);
  const [price, setPrice] = useState(
    items.length === 1 ? String(items[0].request.price) : ""
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false);
  const editing = action === "edit",
    selling = action === "sell";
  const mystery = useMysterySale(selling ? mysterySaleIds(items) : [], busy);
  const total = items.reduce((sum, { request }) => sum + request.price, 0);
  const net = items.reduce((sum, { request }) => sum + request.net, 0);
  const delta = editing ? Number(price) * items.length - total : total;
  const excess =
    action === "renew"
      ? items.length - Math.max(0, MAX_ACTIVE_REQUESTS - (activeCount ?? 0))
      : 0;
  const valid =
    !mystery.blocked &&
    excess <= 0 &&
    (!editing ||
      (isRequestPrice(price) &&
        items.some(({ request }) => request.price !== Number(price))));
  useEffect(() => {
    if (!selling || busy || !items.length) return;
    const controller = new AbortController();
    async function check() {
      if (document.hidden || lock.current) return;
      try {
        const result = await refreshSales(items, controller.signal);
        if (controller.signal.aborted || lock.current) return;
        setBalance(result.balance);
        if (result.changes.length) {
          setItems(result.items);
          setNotice(describe(result.changes));
          setAccepted(false);
        }
      } catch (e) {
        if (!controller.signal.aborted) setError(message(e));
      }
    }
    const timer = setInterval(check, 15000);
    document.addEventListener("visibilitychange", check);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [selling, busy, items, describe, message]);
  async function submit() {
    if (!valid || !items.length || lock.current || (notice && !accepted))
      return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      if (selling) {
        const checked = await refreshSales(items);
        setBalance(checked.balance);
        setItems(checked.items);
        if (checked.changes.length) {
          setNotice(describe(checked.changes));
          setAccepted(false);
          return;
        }
      }
      await applyRequestAction(
        action,
        items,
        editing ? Number(price) : undefined,
        false,
        mystery.confirmed
      );
      onDone(items.length);
    } catch (e) {
      setError(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      onClose={() => {
        if (!busy) onClose(items);
      }}
      className={selling ? "yk-sale-review" : undefined}
      title={t("actions." + action)}
    >
      {selling ? (
        <>
          <DuplicateSaleList
            items={items}
            busy={busy}
            onRemove={index => {
              mystery.reset();
              const rest = items.filter((_, i) => i !== index);
              setAccepted(false);
              if (rest.length) setItems(rest);
              else onClose([]);
            }}
            onChoose={(index, copyId) => {
              mystery.reset();
              setItems(
                items.map((item, i) =>
                  index === i ? { ...item, copyId } : item
                )
              );
            }}
          />
          {notice && (
            <div className="yk-sale-notice">
              <p role="alert">{notice}</p>
              {items.length > 0 && (
                <label>
                  <input
                    type="checkbox"
                    checked={accepted}
                    disabled={busy}
                    onChange={e => setAccepted(e.target.checked)}
                  />{" "}
                  {t("acceptChanges")}
                </label>
              )}
            </div>
          )}
          {error && (
            <p className="text-danger" role="alert">
              {error}
            </p>
          )}
          {mystery.warning}
          <MasterWarning
            action="sale"
            cards={items.flatMap(item =>
              item.copyId ? [{ instanceId: item.copyId }] : []
            )}
          />
          <div className="yk-sale-footer">
            <div className="yk-sale-total">
              <p>{t("saleBreakdown", { gross: total, fee: total - net })}</p>
              {t("saleTotal")}
              <strong>
                <span aria-hidden="true" className="yk-karas-gem" />
                {t("saleAmount", { amount: net })}
              </strong>
              {balance != null && (
                <p>{t("balanceAfterSale", { amount: balance + net })}</p>
              )}
            </div>
            <div className="yk-sale-buttons">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => onClose(items)}
              >
                {t("saleBack")}
              </Button>
              <Button
                disabled={
                  busy || !valid || !items.length || (!!notice && !accepted)
                }
                onClick={() => void submit()}
              >
                {t(busy ? "working" : "saleConfirm")}
              </Button>
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-4">
          <p>{t("selectionCount", { count: items.length })}</p>
          <ul className="yk-order-review">
            {items.map(({ request: r }) => (
              <li key={r.id} className="yk-order-line">
                <div>
                  <strong>{r.card.name}</strong>
                  <p>
                    {r.card.anime} · {r.card.rarity}
                    {r.card.shiny ? " ✧" : ""}
                    {r.card.isEvolved ? " Evolved" : ""}
                  </p>
                </div>
                <Karas amount={r.price} />
              </li>
            ))}
          </ul>
          {editing && (
            <Field
              label={t("newPrice")}
              suffix="Karas"
              inputMode="numeric"
              value={price}
              disabled={busy}
              onChange={event => {
                if (isRequestPriceInput(event.target.value))
                  setPrice(event.target.value);
              }}
              error={
                price && !isRequestPrice(price)
                  ? t("errors.INVALID_REQUEST")
                  : undefined
              }
            />
          )}
          {editing && items.length === 1 && !!items[0].request.competing && (
            <p className="yk-quote">
              {t("competing", { amount: items[0].request.competing })}{" "}
              {items[0].request.competing < 2147483647 &&
                items[0].request.competing >= items[0].request.price && (
                  <button
                    className="yk-order-link"
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setPrice(String(items[0].request.competing! + 1))
                    }
                  >
                    {t("beatOffer", { amount: items[0].request.competing + 1 })}
                  </button>
                )}
            </p>
          )}
          {action === "renew" && <p>{t("renewPrevious")}</p>}
          {excess > 0 && <p role="alert">{t("tooMany", { count: excess })}</p>}
          {(!editing || isRequestPrice(price)) && (
            <strong>
              {t(
                action === "cancel" || delta < 0
                  ? "refundAmount"
                  : editing
                    ? "extraReserve"
                    : "total",
                { amount: Math.abs(delta) }
              )}
            </strong>
          )}
          {error && (
            <p className="text-danger" role="alert">
              {error}
            </p>
          )}
          <div className="flex justify-end">
            <Button disabled={busy || !valid} onClick={() => void submit()}>
              {t(busy ? "working" : "confirmAction")}
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
