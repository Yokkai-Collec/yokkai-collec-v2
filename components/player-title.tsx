"use client";

import { useTranslations } from "next-intl";
import { useCompletionTitles } from "@/components/completion-titles";
import { formatLicenseName } from "@/lib/ui/license-name";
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
  const completions = useCompletionTitles(titleId.startsWith("full_"));
  if (titleId.startsWith("full_"))
    return completions[titleId] ? (
      <>100% {formatLicenseName(completions[titleId].name)}</>
    ) : null;
  return (
    <>{t(t.has(`names.${titleId}`) ? `names.${titleId}` : "names.collector")}</>
  );
}
