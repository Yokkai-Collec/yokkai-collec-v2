"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@/components/ui";
import { acknowledgeMarketRelease } from "@/app/market-release-announcement/actions";
import { MARKET_RELEASE_ID } from "@/lib/ui/market-release-announcement";
import "@/styles/market-release-announcement.css";

const seenInTab = new Set<string>();

export function MarketReleaseNotice({
  enabled,
  userId
}: {
  enabled: boolean;
  userId: string;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!enabled || window.location.pathname.startsWith("/design-system/"))
      return;
    const key = `yokkai:announcement:${MARKET_RELEASE_ID}:${userId}`;
    let timer: ReturnType<typeof setTimeout>;
    function show() {
      if (seenInTab.has(key)) return;
      try {
        if (localStorage.getItem(key)) return;
      } catch {}
      if (document.hidden || document.querySelector("dialog[open]")) {
        timer = setTimeout(show, 500);
        return;
      }
      seenInTab.add(key);
      try {
        localStorage.setItem(key, "1");
      } catch {}
      setOpen(true);
      void acknowledgeMarketRelease().catch(() => undefined);
    }
    timer = setTimeout(show, 600);
    return () => clearTimeout(timer);
  }, [enabled, userId]);
  return (
    <MarketReleaseAnnouncement open={open} onClose={() => setOpen(false)} />
  );
}

const topics = [
  ["buy", "M4 5h6l2 2 2-2h6v15h-6l-2 2-2-2H4z M12 7v15 M6 2h12"],
  ["sell", "M3 4h9l9 9-8 8-10-10z M8 8h.1 M14 4l8 8"],
  [
    "alerts",
    "M6 10a6 6 0 0 1 12 0c0 5 2 5 2 7H4c0-2 2-2 2-7 M10 20q2 2 4 0 M12 2v2"
  ]
] as const;
export function MarketReleaseAnnouncement({
  open,
  onClose
}: {
  open: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("marketReleaseAnnouncement");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("title")}
      hideTitle
      className="yk-market-intro"
    >
      <header>
        <small>{t("label")}</small>
        <h2 aria-hidden="true">{t("title")}</h2>
        <p>{t("lead")}</p>
        <div aria-hidden="true" className="yk-intro-cards">
          <i />
          <i />
          <i />
        </div>
      </header>
      {topics.map(([key, path]) => (
        <section key={key}>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d={path} />
          </svg>
          <div>
            <h3>{t(key)}</h3>
            <p>{t((key + "Body") as "buyBody" | "sellBody" | "alertsBody")}</p>
          </div>
        </section>
      ))}
      <p className="yk-intro-refund">
        <span aria-hidden="true" className="yk-karas-gem" />
        {t("refund")}
      </p>
      <footer>
        <Button variant="secondary" onClick={onClose}>
          {t("close")}
        </Button>
        <Link
          href="/market/requests"
          onClick={onClose}
          className="yk-button yk-button-primary"
        >
          {t("go")} <span aria-hidden="true">→</span>
        </Link>
      </footer>
    </Modal>
  );
}
export function MarketReleaseAnnouncementPreview() {
  const [open, setOpen] = useState(true);
  const t = useTranslations("marketReleaseAnnouncement");
  return (
    <>
      <Button onClick={() => setOpen(true)}>{t("title")}</Button>
      <MarketReleaseAnnouncement open={open} onClose={() => setOpen(false)} />
    </>
  );
}
