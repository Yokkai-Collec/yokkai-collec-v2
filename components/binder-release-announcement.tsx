"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@/components/ui";
import { PrestigeReleaseAnnouncement } from "@/components/prestige-release-announcement";
import { acknowledgeBinderRelease } from "@/app/binder-release-announcement/actions";
import { BINDER_RELEASE_ID } from "@/lib/ui/binder-release-announcement";
import "@/styles/binder-release-announcement.css";

const seenInTab = new Set<string>();

export function BinderReleaseNotice({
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
    const key = `yokkai:announcement:${BINDER_RELEASE_ID}:${userId}`;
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
      void acknowledgeBinderRelease().catch(() => undefined);
    }
    timer = setTimeout(show, 1100);
    return () => clearTimeout(timer);
  }, [enabled, userId]);
  return (
    <PrestigeReleaseAnnouncement open={open} onClose={() => setOpen(false)} />
  );
}

export function BinderReleaseAnnouncement({
  open,
  onClose
}: {
  open: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("binderReleaseAnnouncement");
  const topics = [
    { key: "selection", path: "m5 12 4 4L19 6" },
    { key: "lock", path: "M7 10V7a5 5 0 0 1 10 0v3M5 10h14v11H5z" },
    { key: "review", path: "m6 6 12 12M18 6 6 18" }
  ] as const;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("title")}
      hideTitle
      className="yk-binder-release-announcement"
    >
      <header className="yk-binder-release-hero">
        <div>
          <p className="yk-binder-release-label">{t("update")}</p>
          <h2 aria-hidden="true">{t("title")}</h2>
          <p className="yk-binder-release-lead">{t("intro")}</p>
        </div>
        <svg
          className="yk-binder-release-art"
          viewBox="0 0 128 144"
          fill="none"
          aria-hidden="true"
        >
          <rect
            x="16"
            y="10"
            width="98"
            height="124"
            rx="13"
            fill="#13243c"
            stroke="currentColor"
            strokeWidth="2"
          />
          <path
            d="M34 10v124M10 44h12m-12 28h12m-12 28h12"
            stroke="currentColor"
            strokeWidth="4"
            strokeLinecap="round"
          />
          <rect
            x="46"
            y="28"
            width="25"
            height="39"
            rx="4"
            fill="#243d60"
            stroke="#b9c9e6"
          />
          <rect
            x="79"
            y="28"
            width="25"
            height="39"
            rx="4"
            fill="#243d60"
            stroke="#b9c9e6"
          />
          <rect
            x="46"
            y="78"
            width="25"
            height="39"
            rx="4"
            fill="#243d60"
            stroke="#b9c9e6"
          />
          <rect
            x="79"
            y="78"
            width="25"
            height="39"
            rx="4"
            fill="#243d60"
            stroke="#b9c9e6"
          />
          <circle cx="68" cy="30" r="10" fill="currentColor" />
          <path
            d="m63 30 3 3 6-7"
            stroke="#102035"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </header>
      <div className="yk-binder-release-topics">
        {topics.map(({ key, path }) => (
          <section key={key}>
            <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d={path}
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <h3>{t(`${key}Title`)}</h3>
            <p>{t(`${key}Body`)}</p>
          </section>
        ))}
      </div>
      <p className="yk-binder-release-protection">{t("protectedCards")}</p>
      <footer className="yk-binder-release-actions">
        <Button variant="secondary" onClick={onClose}>
          {t("dismiss")}
        </Button>
        <Link
          href="/collection?view=binders"
          onClick={onClose}
          className="yk-button yk-button-primary"
        >
          {t("openBinders")}
        </Link>
      </footer>
    </Modal>
  );
}

export function BinderReleaseAnnouncementPreview({
  management = false
}: {
  management?: boolean;
}) {
  const t = useTranslations("binderReleaseAnnouncement");
  const [open, setOpen] = useState(true);
  const Preview = management
    ? BinderReleaseAnnouncement
    : PrestigeReleaseAnnouncement;
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        {t(management ? "title" : "prestige.title")}
      </Button>
      <Preview open={open} onClose={() => setOpen(false)} />
    </>
  );
}
