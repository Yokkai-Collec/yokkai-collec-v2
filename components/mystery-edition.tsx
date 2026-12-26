"use client";

import { useFormatter, useTranslations } from "next-intl";
import { useState, useEffect, useId } from "react";
import { lookupEdition, type EditionOrigin } from "@/lib/data/mystery-editions";
import "@/styles/mystery-edition.css";

// A separate overlay keeps the original rarity border and Shiny artwork intact.
export function SpecialFrame() {
  const id = useId();
  const gold = "url(#" + id + "-gold)";
  const blue = "url(#" + id + "-blue)";
  return (
    <svg
      aria-hidden="true"
      className="mv-special-frame"
      viewBox="0 0 200 280"
      fill="none"
      strokeLinejoin="round"
    >
      <defs>
        <linearGradient id={id + "-gold"} x1="0%" y1="0%" x2="95%" y2="100%">
          <stop stopColor="#fff8d2" />
          <stop offset=".23" stopColor="#bf802f" />
          <stop offset=".46" stopColor="#fff4b7" />
          <stop offset=".6" stopColor="#fec76a" />
          <stop offset=".8" stopColor="#a9692b" />
          <stop offset="1" stopColor="#ffed9c" />
        </linearGradient>
        <linearGradient id={id + "-blue"} x2="0%" y2="100%">
          <stop stopColor="#c1f5ff" />
          <stop offset=".25" stopColor="#2273ce" />
          <stop offset=".5" stopColor="#74e4ff" />
          <stop offset=".8" stopColor="#154199" />
          <stop offset="1" stopColor="#a7ecff" />
        </linearGradient>
      </defs>
      <rect
        x="-2"
        y="-2"
        width="204"
        height="284"
        rx="14"
        stroke="#061635"
        strokeWidth="6"
      />
      <rect
        x="-2"
        y="-2"
        width="204"
        height="284"
        rx="14"
        stroke={blue}
        strokeWidth="3.5"
      />
      <rect
        x="-4"
        y="-4"
        width="208"
        height="288"
        rx="16"
        stroke={gold}
        strokeWidth="1.6"
      />
      <rect
        className="mv-special-trace"
        x="-2"
        y="-2"
        width="204"
        height="284"
        rx="14"
        stroke="#ecffff"
        strokeWidth="2.6"
        pathLength="100"
        strokeDasharray="9 41"
        strokeLinecap="round"
      />
      {[0, 180].map(angle => (
        <g
          key={angle}
          style={{ rotate: angle + "deg", transformOrigin: "center" }}
        >
          <path
            d="M-4 49V9L9-4H51L31 1H13L1 13V30Z M204 49V9L191-4H149L169 1H187L199 13V30Z"
            fill="#0b2452"
            stroke={gold}
            strokeWidth="2"
          />
          <path
            d="M0 10 10 0H25L12 4 4 12 0 25Z M200 10 190 0H175L188 4 196 12 200 25Z"
            fill={gold}
          />
          <path
            d="M-3 116 3 140-3 164-9 140Z"
            fill="#0a2351"
            stroke={gold}
            strokeWidth="1.6"
          />
          <path d="m-3 129 3 11-3 11-3-11Z" fill={blue} />
          <path
            d="M53-3 75-7 100-4 125-7 147-3 120 1H80Z"
            fill="#102c60"
            stroke={gold}
            strokeWidth="1.5"
          />
          <path
            d="M84-3 100-13 116-3 100 7Z"
            fill="#061635"
            stroke={gold}
            strokeWidth="2"
          />
          <path d="M90-3 100-10 110-3 100 4Z" fill={blue} />
          <path d="M90-3 100-10 97-3 100 4Z" fill="#c6f5ff" />
          <path
            className="mv-special-glint"
            d="M100-12 102-5 110-3 102-1 100 6 98-1 90-3 98-5Z"
            fill="white"
          />
        </g>
      ))}
    </svg>
  );
}

export function EditionLabel({ origin }: { origin: EditionOrigin }) {
  const t = useTranslations("collectionShared");
  const fmt = useFormatter();
  return (
    <div className="yk-edition-label">
      <strong>{t("mysteryEdition")}</strong>
      <span>
        {t("mysteryOrigin", {
          date: fmt.dateTime(new Date(origin.closedAt), {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            timeZone: "Europe/Paris"
          }),
          count: origin.participants ?? "100+"
        })}
      </span>
    </div>
  );
}

export default function CopyEdition({
  instanceId,
  listingId,
  mysteryEdition,
  marker,
  details
}: {
  instanceId?: string;
  listingId?: string;
  mysteryEdition?: EditionOrigin;
  marker?: boolean;
  details?: boolean;
}) {
  const t = useTranslations("collectionShared");
  const id = listingId ?? instanceId;
  const [resolved, setResolved] = useState<{
    id: string;
    origin?: EditionOrigin;
  }>();
  useEffect(() => {
    if (!id || mysteryEdition) return;
    let active = true;
    lookupEdition(id, !!listingId).then(origin => {
      if (active && origin) setResolved({ id, origin });
    });
    return () => {
      active = false;
    };
  }, [id, listingId, mysteryEdition]);
  const origin =
    mysteryEdition ?? (resolved?.id === id ? resolved?.origin : undefined);
  if (!origin) return null;
  if (details) return <EditionLabel origin={origin} />;
  if (marker) return <span title={t("mysteryEdition")}> 💎</span>;
  return (
    <>
      <SpecialFrame />
      <span className="sr-only">{t("mysteryEdition")}</span>
    </>
  );
}
