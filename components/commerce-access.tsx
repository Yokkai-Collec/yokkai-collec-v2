"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { createClient } from "@/utils/supabase/client";

type Access = "checking" | "allowed" | "blocked" | "error";
const listeners = new Set<() => void>();
let current: Access = "checking";
let pending: AbortController | null = null;

function publish(value: Access) {
  current = value;
  for (const notify of listeners) notify();
}

// One read for the whole visible market, not one per card. The database
// always makes the final decision, including for previously opened tabs.
async function refresh() {
  if (pending || !listeners.size) return;
  const controller = new AbortController();
  pending = controller;
  const timeout = window.setTimeout(() => controller.abort(), 10000);
  try {
    const { data, error } = await createClient()
      .from("discord_commerce_status")
      .select("validated")
      .abortSignal(controller.signal)
      .maybeSingle();
    if (pending === controller)
      publish(
        error ? "error" : data?.validated === false ? "blocked" : "allowed"
      );
  } catch {
    if (pending === controller) publish("error");
  } finally {
    window.clearTimeout(timeout);
    if (pending === controller) pending = null;
  }
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  if (listeners.size === 1) {
    window.addEventListener("focus", refresh);
    void refresh();
  }
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      window.removeEventListener("focus", refresh);
      pending?.abort();
      pending = null;
      current = "checking";
    }
  };
}

const snapshot = () => current;
const server = (): Access => "checking";
const skip = () => () => {};
export function useCommerceAccess(enabled = true) {
  const state = useSyncExternalStore(
    enabled ? subscribe : skip,
    snapshot,
    server
  );
  return enabled ? state : "allowed";
}

export function CommerceNotice({ state }: { state: Access }) {
  const t = useTranslations("discordValidation");
  if (state === "allowed" || state === "checking") return null;
  return state === "error" ? (
    <button
      className="yk-button yk-button-secondary"
      type="button"
      onClick={() => void refresh()}
    >
      {t("retry")}
    </button>
  ) : (
    <Link
      href="/#discord-validation"
      className="inline-block py-2 text-sm text-amber-200 underline"
    >
      {t("required")}
    </Link>
  );
}

export function CommerceGate({
  children,
  enabled = true
}: {
  children: React.ReactNode;
  enabled?: boolean;
}) {
  const state = useCommerceAccess(enabled);
  if (state === "checking")
    return (
      <fieldset disabled className="contents" aria-busy="true">
        {children}
      </fieldset>
    );
  return state === "allowed" ? children : <CommerceNotice state={state} />;
}
