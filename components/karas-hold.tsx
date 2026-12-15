import { useLocale, useTranslations } from "next-intl";

export function KarasHold({ until }: { until?: string | null }) {
  const t = useTranslations("achievementUi");
  const locale = useLocale();
  if (!until) return t("holdProcessing");
  if (until === "infinity") return t("holdMissing");
  return t("holdUntil", {
    date: new Date(until).toLocaleString(locale, {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit"
    })
  });
}
