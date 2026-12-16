"use client";

import { useTranslations } from "next-intl";
import { UnreadBadge } from "@/components/unread-badge";

export function NewTitlesBadge({ count }: { count: number }) {
  const t = useTranslations("playerTitles");
  return (
    <UnreadBadge
      count={count}
      label={t("newTitles", { count })}
      accessibleLabel={t("newTitles", { count })}
    />
  );
}

export function PlayerTitle({ titleId = "collector" }: { titleId?: string }) {
  const t = useTranslations("playerTitles");
  return (
    <>{t(t.has(`names.${titleId}`) ? `names.${titleId}` : "names.collector")}</>
  );
}
