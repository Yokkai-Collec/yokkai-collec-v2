"use client";

import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Button, Karas } from "@/components/ui";
import { EventBannerCountdown } from "@/components/event-banner";
import type { ChristmasState } from "@/lib/data/christmas-event";
import "@/styles/blackout-shop.css";

export function ChristmasPackPurchase({
  event,
  disabled,
  purchasing,
  onBuy
}: {
  event: ChristmasState;
  disabled: boolean;
  purchasing: boolean;
  onBuy: (quantity: number) => Promise<boolean>;
}) {
  const t = useTranslations("christmas");
  const events = useTranslations("events");
  const blackout = useTranslations("blackout");
  const format = useFormatter();
  const [selection, setSelection] = useState(1);
  const limit = event.packPurchaseLimit;
  const [now, setNow] = useState<number>();
  const boundary = event.active ? (event.nextResetAt ?? event.endsAt) : null;
  useEffect(() => {
    if (!boundary) return;
    function tick() {
      setNow(Date.now());
    }
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [boundary]);
  const maxQuantity = event.active
    ? Math.max(0, Math.min(limit, Math.floor(event.balance / event.packPrice)))
    : 0;
  const quantity = Math.min(selection, Math.max(1, maxQuantity));
  const blocked = disabled || purchasing || maxQuantity === 0;

  let label = t("buyPackOrder");
  if (purchasing) label = blackout("purchasing");
  else if (!event.active) label = blackout("shopClosed");
  else if (limit <= 0) label = t("purchaseLimitReached");
  else if (maxQuantity === 0) label = blackout("notEnoughKaras");

  async function buy() {
    if (await onBuy(quantity)) setSelection(1);
  }

  return (
    <>
      {event.active && (
        <div className="yk-christmas-pack-terms">
          <p aria-live="polite">{t("purchaseRemaining", { count: limit })}</p>
          {event.freePacksToday != null && (
            <p>{t("dailyFreePacks", { count: event.freePacksToday })}</p>
          )}
          {event.lrRatePerPack != null && (
            <p>
              {t("christmasChancePerPack", {
                rate: format.number(event.lrRatePerPack, {
                  style: "percent",
                  maximumFractionDigits: 3
                })
              })}
            </p>
          )}
          {boundary && (
            <p>
              {event.nextResetAt ? t("nextPackReset") : events("endsIn")}{" "}
              <EventBannerCountdown end={boundary} now={now} />
            </p>
          )}
        </div>
      )}
      <div className="yk-blackout-purchase-row yk-christmas-purchase">
        <div
          className="yk-blackout-quantity"
          role="group"
          aria-label={blackout("quantity")}
        >
          <button
            type="button"
            aria-label={blackout("decreaseQuantity")}
            disabled={blocked || quantity <= 1}
            onClick={() => setSelection(quantity - 1)}
          >
            −
          </button>
          <output aria-label={blackout("quantity")}>
            {format.number(quantity)}
          </output>
          <button
            type="button"
            aria-label={blackout("increaseQuantity")}
            disabled={blocked || quantity >= maxQuantity}
            onClick={() => setSelection(quantity + 1)}
          >
            +
          </button>
        </div>
        <div className="yk-christmas-purchase-total">
          <span>{t("purchaseTotal")}</span>
          <output aria-label={t("purchaseTotal")}>
            <Karas amount={quantity * event.packPrice} />
          </output>
        </div>
        <Button
          className="yk-blackout-buy"
          disabled={blocked}
          onClick={() => void buy()}
        >
          {label}
        </Button>
      </div>
    </>
  );
}
