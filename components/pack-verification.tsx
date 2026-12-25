"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { BoosterKind } from "@/lib/ui/booster-opening-document";

type Status =
  "loading" | "widget" | "checking" | "verified" | "failed" | "wait";

export function PackVerification({
  kind,
  onClose
}: {
  kind: BoosterKind;
  onClose: () => void;
}) {
  const t = useTranslations("gameUi");
  const locale = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const target = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<Status>("loading");
  const [ready, setReady] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const api = window.turnstile;
    let widget: string | undefined;
    let sent = false;
    const update = (state: Status) => {
      if (!controller.signal.aborted) setStatus(state);
    };
    const fail = () => {
      if (!sent) update("failed");
    };
    const post = async (fields: object) => {
      const response = await fetch("/api/security/pack-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, ...fields }),
        cache: "no-store",
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
      });
      if (response.status === 429) {
        update("wait");
        return null;
      }
      if (!response.ok) throw new Error("PACK_VERIFICATION_FAILED");
      return response.json();
    };
    const start = async () => {
      try {
        const init = await post({});
        if (!init || controller.signal.aborted) return;
        if (!api || !target.current) {
          fail();
          return;
        }
        update("widget");
        widget = api.render(target.current, {
          sitekey: init.siteKey,
          action: "pack_" + kind,
          cData: init.challenge,
          theme: "auto",
          size: "compact",
          language: locale === "fr" ? "fr" : "en",
          retry: "never",
          callback(token) {
            if (sent || controller.signal.aborted) return;
            sent = true;
            update("checking");
            void post({ token, challenge: init.challenge })
              .then(result =>
                update(result?.verified === true ? "verified" : "failed")
              )
              .catch(() => update("failed"));
          },
          "error-callback": fail,
          "expired-callback": fail,
          "timeout-callback": fail
        });
      } catch {
        fail();
      }
    };
    const timer = window.setTimeout(() => void start(), 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
      if (widget !== undefined) api?.remove(widget);
    };
  }, [ready, kind, locale, attempt]);
  useEffect(() => {
    if (status !== "loading" && status !== "widget" && status !== "verified")
      return;
    const timer = window.setTimeout(
      () => setStatus("failed"),
      status === "verified" ? 90000 : status === "widget" ? 290000 : 20000
    );
    return () => window.clearTimeout(timer);
  }, [status]);
  const retry = status === "failed" || status === "wait";
  return (
    <dialog
      ref={dialog}
      onCancel={onClose}
      aria-labelledby="pack-check-title"
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl border border-white/15 bg-[#0b101e] p-5 text-center text-white backdrop:bg-black/70"
    >
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => setReady(true)}
        onError={() => setStatus("failed")}
      />
      <h2 id="pack-check-title" className="text-xl font-bold">
        {t("packCheckTitle")}
      </h2>
      <p className="mt-3 text-sm leading-6 text-slate-300" role="status">
        {status === "verified"
          ? t("packCheckDone")
          : status === "wait"
            ? t("packCheckWait")
            : retry
              ? t("packCheckFailed")
              : status === "checking"
                ? t("packCheckPending")
                : t("packCheckIntro")}
      </p>
      <div
        ref={target}
        className={status === "widget" ? "mt-4 flex justify-center" : "hidden"}
      />
      {retry && (
        <button
          type="button"
          className="mt-4 min-h-11 w-full rounded-xl bg-amber-200 px-4 font-bold text-slate-950"
          onClick={() => {
            if (!window.turnstile) {
              window.location.reload();
              return;
            }
            setStatus("loading");
            setReady(true);
            setAttempt(v => v + 1);
          }}
        >
          {t("packCheckRetry")}
        </button>
      )}
      <button
        type="button"
        className="mt-3 min-h-11 w-full rounded-xl border border-white/25 px-3 font-semibold"
        onClick={onClose}
      >
        {status === "verified" ? t("packCheckReturn") : t("packCheckCancel")}
      </button>
    </dialog>
  );
}
