"use client";

import { useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import { useTranslations } from "next-intl";
import {
  CARD_COSMETIC_DISPLAY,
  replayCardCosmeticColor
} from "@/lib/ui/card-cosmetics";

export function CardCosmeticEntry({
  onCustomize,
  onBack,
  customizing,
  busy,
  frozen,
  customizeButtonRef,
  customizeActionsRef,
  finishPreview,
  children
}: {
  onCustomize: () => void;
  onBack: () => void;
  customizing: boolean;
  busy: boolean;
  frozen?: boolean;
  customizeButtonRef: Ref<HTMLButtonElement>;
  customizeActionsRef?: Ref<HTMLDivElement>;
  finishPreview?: string | null;
  children: ReactNode;
}) {
  const t = useTranslations("cosmeticShop");
  const art = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!finishPreview) return;
    const effect = CARD_COSMETIC_DISPLAY[finishPreview];
    if (effect?.reflectionColor)
      replayCardCosmeticColor(art.current, "reflection");
    if (effect?.lightningColor)
      replayCardCosmeticColor(art.current, "lightning");
  }, [finishPreview]);
  return (
    <>
      <div ref={art} className="yk-detail-art">
        {children}
      </div>
      <div
        ref={customizing ? customizeActionsRef : undefined}
        className="yk-detail-cosmetic-actions"
      >
        <button
          type="button"
          ref={customizeButtonRef}
          onClick={customizing ? onBack : onCustomize}
          disabled={customizing ? busy : frozen}
          title={frozen && !customizing ? t("auctionEffectsLocked") : undefined}
          className="yk-button yk-button-primary"
        >
          {t(customizing ? "backToCardDetails" : "customize")}
        </button>
      </div>
    </>
  );
}
