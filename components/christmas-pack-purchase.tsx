"use client";

import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@/components/ui";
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
  const blackout = useTranslations("blackout");
  const format = useFormatter();
  const [selection, setSelection] = useState(1);
  const limit = event.packPurchaseLimit ?? 1;
  const maxQuantity = event.active
    ? Math.max(0, Math.min(limit, Math.floor(event.balance / event.packPrice)))
    : 0;
  const quantity = Math.min(selection, maxQuantity);
  const blocked = disabled || purchasing;

  let label = t("buyPacks", { quantity, total: quantity * event.packPrice });
  if (purchasing) label = blackout("purchasing");
  else if (!event.active) label = blackout("shopClosed");
  else if (limit <= 0) label = t("purchaseLimitReached");
  else if (quantity === 0) label = blackout("notEnoughKaras");

  async function buy() {
    if (await onBuy(quantity)) setSelection(1);
  }

  return (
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
      <Button
        className="yk-blackout-buy"
        disabled={blocked || quantity === 0}
        onClick={() => void buy()}
      >
        {label}
      </Button>
    </div>
  );
}
