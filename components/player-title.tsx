"use client";

import { useTranslations } from "next-intl";
import { useCompletionTitles } from "@/components/completion-titles";
import { completionTitle } from "@/lib/ui/completion-title";
import { UnreadBadge } from "@/components/unread-badge";
import { LoginTitle } from "@/components/login-title";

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
  const names = useTranslations("playerTitles.names");
  const completions = useCompletionTitles(titleId.startsWith("full_"));
  if (titleId.startsWith("full_"))
    return completions[titleId] ? (
      <>{completionTitle(titleId, completions[titleId].name, names)}</>
    ) : null;
  return (
    <LoginTitle id={titleId}>
      {t(t.has(`names.${titleId}`) ? `names.${titleId}` : "names.collector")}
    </LoginTitle>
  );
}
