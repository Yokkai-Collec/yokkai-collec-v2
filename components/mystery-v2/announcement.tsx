"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  MYSTERY_V2_ANNOUNCEMENT_ID as release,
  hasMysteryAnnouncementReceipt,
  mysteryAnnouncementKey,
  rememberMysteryAnnouncement
} from "@/lib/ui/mystery-auction-announcement";
import {
  choiceThreshold,
  specialThreshold,
  type Edition
} from "@/lib/ui/mystery-v2-rules";
import { MysteryCardBack } from "@/components/event-scene";
import { CardPair } from "./bonus-showcase";
import { AuctionGuide, type GuideTopic } from "./guide";
import { Icon } from "./art";
import { Dialog } from "./ui";
import "@/styles/mystery-v2.css";
import s from "./announcement.module.css";

const shown = new Set<string>();

function storage() {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

type Props = {
  auctionId?: string;
  edition?: Edition;
  count?: number;
} & (
  { viewerId: string; preview?: false } | { preview: true; viewerId?: never }
);

export default function MysteryAnnouncement({
  viewerId,
  preview,
  auctionId,
  edition,
  count = 0
}: Props) {
  const t = useTranslations("mysteryV2");
  const [open, setOpen] = useState(false);
  const [guide, setGuide] = useState<GuideTopic>();
  useEffect(() => {
    const key = preview ? null : mysteryAnnouncementKey(viewerId, release);
    const seen = () =>
      !preview &&
      (shown.has(viewerId) ||
        hasMysteryAnnouncementReceipt(storage(), viewerId, release));
    if (seen()) return;
    let timer: ReturnType<typeof setTimeout>;
    function show() {
      if (seen()) return;
      if (
        document.hidden ||
        document.querySelector(
          'dialog:modal, [role="dialog"][aria-modal="true"]'
        )
      ) {
        timer = setTimeout(show, 500);
        return;
      }
      setOpen(true);
      if (!preview) {
        shown.add(viewerId);
        rememberMysteryAnnouncement(storage(), viewerId, release);
      }
    }
    function onStorage(event: StorageEvent) {
      if (key && event.key === key && event.newValue === "1") {
        clearTimeout(timer);
        setOpen(false);
      }
    }
    timer = setTimeout(show, preview ? 50 : 1000);
    window.addEventListener("storage", onStorage);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("storage", onStorage);
    };
  }, [viewerId, preview]);

  if (!open) return null;
  const close = () => setOpen(false);
  const join = preview || auctionId;
  return (
    <div className={`mv-root ${s.scope}`}>
      {guide ? (
        <AuctionGuide
          edition={edition}
          count={count}
          initialTopic={guide}
          close={() => setGuide(undefined)}
        />
      ) : (
        <Dialog
          className={s.dialog}
          title={t("announcement.title")}
          close={close}
        >
          <div className={s.body}>
            <div className={s.hero}>
              <div>
                <span>{t("announcement.time")}</span>
                <h3>{t("announcement.headline")}</h3>
                <p>{t("announcement.intro")}</p>
              </div>
              <MysteryCardBack />
            </div>
            <div className={s.rule}>
              <Icon name="gavel" size={21} />
              <div>
                <h3>{t("announcement.bid")}</h3>
                <p>{t("announcement.bidBody")}</p>
              </div>
            </div>
            <div className={s.rule}>
              <Icon name="flame" size={21} />
              <div>
                <h3>{t("announcement.final")}</h3>
                <p>{t("announcement.finalBody")}</p>
              </div>
            </div>
            {(
              [
                ["double", choiceThreshold],
                ["special", specialThreshold]
              ] as const
            ).map(([topic, n]) => (
              <button
                key={topic}
                className={s.reward}
                data-type={topic}
                type="button"
                onClick={() => setGuide(topic)}
                aria-haspopup="dialog"
              >
                <CardPair special={topic === "special"} />
                <span>
                  <b>
                    {t("participants", { n })} ·{" "}
                    {t(topic === "special" ? "specialGoal" : "goal75")}
                  </b>
                  <span>
                    {t(
                      topic === "special"
                        ? "announcement.special"
                        : "announcement.choice"
                    )}
                  </span>
                </span>
                <Icon name="right" />
              </button>
            ))}
          </div>
          <footer className={s.actions}>
            <button
              type="button"
              onClick={() => setGuide("rules")}
              aria-haspopup="dialog"
              className={join ? "" : s.primary}
            >
              <Icon name="book" />
              {t("announcement.guide")}
            </button>
            {auctionId && !preview ? (
              <Link
                href={`/market/${auctionId}`}
                className={s.primary}
                onClick={close}
              >
                {t("announcement.join")} <Icon name="arrow" />
              </Link>
            ) : (
              <button
                type="button"
                onClick={close}
                className={preview ? s.primary : ""}
              >
                {t(preview ? "announcement.join" : "announcement.dismiss")}
                {preview && <Icon name="arrow" />}
              </button>
            )}
          </footer>
        </Dialog>
      )}
    </div>
  );
}
