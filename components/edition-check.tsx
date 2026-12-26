"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { CollectedCard } from "@/lib/data/cards";
import type { EditionOrigin } from "@/lib/data/mystery-editions";

// A previous selection's verification must never unlock the next one.
export function useEditionCheck(cards: CollectedCard[]) {
  const key = cards
    .filter(
      card =>
        (card.rarity === "SSR" || card.rarity === "LR") &&
        !card.mysteryEditionChecked &&
        !card.mysteryEdition &&
        /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(card.instanceId)
    )
    .map(card => card.instanceId)
    .sort()
    .join(",");
  const [verified, setVerified] = useState<{
    key: string;
    origins: Map<string, EditionOrigin> | null;
  }>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (!key) return;
    let active = true;
    async function check() {
      const { lookupEdition } = await import("@/lib/data/mystery-editions");
      const ids = key.split(",");
      const results = await Promise.all(
        ids.map(id => lookupEdition(id, false))
      );
      const origins = new Map<string, EditionOrigin>();
      results.forEach((origin, i) => {
        if (origin) origins.set(ids[i], origin);
      });
      if (active)
        setVerified({ key, origins: results.includes(null) ? null : origins });
    }
    void check().catch(() => {
      if (active) setVerified({ key, origins: null });
    });
    return () => {
      active = false;
    };
  }, [key, attempt]);
  const resolved = verified?.key === key ? verified.origins : undefined;
  return {
    specialCount: cards.filter(
      card => card.mysteryEdition || resolved?.has(card.instanceId)
    ).length,
    origins: resolved ?? undefined,
    blocked: !!key && !resolved,
    checking: !!key && resolved === undefined,
    failed: resolved === null,
    retry: () => {
      setVerified(undefined);
      retry(n => n + 1);
    }
  };
}

export type EditionCheck = ReturnType<typeof useEditionCheck>;

export function EditionCheckStatus({
  check,
  trade
}: {
  check: EditionCheck;
  trade?: boolean;
}) {
  const t = useTranslations("collectionUi");
  if (check.checking)
    return (
      <p role="status" className="text-xs">
        {t("checkingEditions")}
      </p>
    );
  if (!check.failed)
    return trade && check.specialCount > 0 ? (
      <p className="text-xs text-warning">
        {t("tradeEditionCount", { count: check.specialCount })}
      </p>
    ) : null;
  return (
    <p role="alert" className="text-xs text-warning">
      {t("editionCheckFailed")}{" "}
      <button type="button" className="underline" onClick={check.retry}>
        {t("retryEditionCheck")}
      </button>
    </p>
  );
}
