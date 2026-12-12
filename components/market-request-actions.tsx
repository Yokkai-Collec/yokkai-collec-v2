"use client";
import Image from "next/image";
import { cardRarityLabel } from "@/lib/ui/card-rarity-label";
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
function DuplicateSaleList({
  items,
  busy,
  onChoose
}: {
  items: SelectedRequest[];
  busy: boolean;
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
            });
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
              <Karas amount={r.price} />
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function RequestReview({
  review,
  onClose,
  onDone,
  message
}: {
  review: Review;
  onClose: (items: SelectedRequest[]) => void;
  onDone: () => void;
  message: (e: unknown) => string;
}) {
  const { action } = review;
  const t = useTranslations("marketRequests");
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
            onChoose={(index, copyId) =>
              setItems(
                items.map((item, i) =>
                  index === i ? { ...item, copyId } : item
                )
              )
            }
          />
          {error && (
            <p className="text-danger" role="alert">
              {error}
            </p>
          )}
          <div className="yk-sale-footer">
            <div className="yk-sale-total">
              {t("saleTotal")}
              <strong>
                <span aria-hidden="true" className="yk-karas-gem" />
                {t("saleAmount", { amount: total })}
              </strong>
            </div>
            <div className="yk-sale-buttons">
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => onClose(items)}
              >
                {t("saleBack")}
              </Button>
              <Button disabled={busy} onClick={() => void submit()}>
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
