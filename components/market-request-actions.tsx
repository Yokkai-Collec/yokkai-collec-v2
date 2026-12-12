"use client";
import { useState, useRef } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Button, Field, Karas, Modal } from "@/components/ui";
import {
  applyRequestAction,
  type RequestAction,
  type SelectedRequest,
  type MarketRequest
} from "@/lib/data/market-requests";
import {
  isRequestPrice,
  isRequestPriceInput
} from "@/lib/ui/market-request-drafts";

export type Review = { action: RequestAction; items: SelectedRequest[] };
export function selectRequest(request: MarketRequest): SelectedRequest {
  return {
    request,
    key: crypto.randomUUID(),
    copyId: request.copies.at(-1)?.id
  };
}
export function RequestReview({
  review,
  onClose,
  onDone,
  message
}: {
  review: Review;
  onClose: () => void;
  onDone: () => void;
  message: (e: unknown) => string;
}) {
  const { action } = review;
  const t = useTranslations("marketRequests"),
    format = useFormatter();
  const [items, setItems] = useState(review.items);
  const [price, setPrice] = useState(
    items.length === 1 ? String(items[0].request.price) : ""
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const lock = useRef(false);
  const editing = action === "edit",
    selling = action === "sell";
  const total = items.reduce((sum, { request }) => sum + request.price, 0);
  const delta = editing ? Number(price) * items.length - total : total;
  const valid =
    !editing ||
    (isRequestPrice(price) &&
      items.some(({ request }) => request.price !== Number(price)));
  async function submit() {
    if (!valid || lock.current) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      await applyRequestAction(
        action,
        items,
        editing ? Number(price) : undefined
      );
      onDone();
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
        if (!busy) onClose();
      }}
      title={t("actions." + action)}
    >
      <div className="space-y-4">
        <p>{t("selectionCount", { count: items.length })}</p>
        <ul className="yk-order-review">
          {items.map(({ request: r, copyId }, index) => (
            <li key={r.id} className="yk-order-line">
              <div>
                <strong>{r.card.name}</strong>
                <p>
                  {r.card.anime} · {r.card.rarity}
                  {r.card.shiny ? " ✧" : ""}
                  {r.card.isEvolved ? " Evolved" : ""}
                  {selling ? " · " + r.buyer.pseudo : ""}
                </p>
              </div>
              <Karas amount={r.price} />
              {selling && (
                <select
                  className="yk-field-control"
                  aria-label={t("chooseCopy") + " · " + r.card.name}
                  value={copyId}
                  disabled={busy}
                  onChange={event =>
                    setItems(
                      items.map((item, i) =>
                        index === i
                          ? { ...item, copyId: event.target.value }
                          : item
                      )
                    )
                  }
                >
                  {r.copies.map((copy, i) => (
                    <option key={copy.id} value={copy.id}>
                      {t("copy", {
                        index: i + 1,
                        date: format.dateTime(new Date(copy.obtainedAt))
                      })}
                    </option>
                  ))}
                </select>
              )}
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
        {(!editing || isRequestPrice(price)) && (
          <strong>
            {t(
              selling
                ? "net"
                : action === "cancel" || delta < 0
                  ? "refundAmount"
                  : editing
                    ? "extraReserve"
                    : "total",
              { amount: Math.abs(delta) }
            )}
          </strong>
        )}
        {selling && <p>{t("duplicatesWarning")}</p>}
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
    </Modal>
  );
}
