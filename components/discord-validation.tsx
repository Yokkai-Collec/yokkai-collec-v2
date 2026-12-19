"use client";

import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";

export function DiscordValidation({
  validated,
  unavailable = false
}: {
  validated: boolean;
  unavailable?: boolean;
}) {
  const t = useTranslations("discordValidation");
  const result = useSearchParams().get("discord-validation");
  if (unavailable)
    return (
      <section id="discord-validation" className="yk-home-discord" role="alert">
        <p>{t("unavailable")}</p>
        <button
          className="yk-button yk-button-primary"
          type="button"
          onClick={() => window.location.reload()}
        >
          {t("retry")}
        </button>
      </section>
    );
  if (validated && !result) return null;
  const message =
    result === "mismatch"
      ? "mismatch"
      : result === "too-young"
        ? "tooYoung"
        : result === "used"
          ? "used"
          : result === "denied"
            ? "denied"
            : "error";
  return (
    <section
      id="discord-validation"
      className="yk-home-discord yk-home-validation scroll-mt-24"
      aria-labelledby="discord-validation-title"
    >
      <div className="yk-validation-copy max-w-3xl">
        <h2 id="discord-validation-title">
          {t(validated ? "success" : "title")}
        </h2>
        <p>{t(validated ? "ready" : "description")}</p>
        {!validated && result && (
          <div role="alert" className="mt-2 text-sm text-amber-200">
            {t(message)}
          </div>
        )}
      </div>
      {!validated && (
        <form action="/api/discord-reward?action=validate" method="post">
          <button
            type="submit"
            className="yk-button yk-button-primary min-h-11"
          >
            {t("action")}
          </button>
        </form>
      )}
    </section>
  );
}
