"use client";
import { useEffect, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Karas } from "@/components/ui";
import { createClient } from "@/utils/supabase/client";
import s from "./certificate.module.css";
function Emblem() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 64"
      className={s.emblem}
      fill="none"
      stroke="currentColor"
    >
      <circle cx="32" cy="32" r="28" strokeDasharray="1 3" strokeWidth="3" />
      <circle cx="32" cy="32" r="24" opacity=".6" />
      <path d="M32 2 52 32 32 62 12 32Z" fill="#121522" />
      <path
        d="M13 13 32 21 51 13 43 32 51 51 32 43 13 51 21 32Z"
        opacity=".6"
      />
      <path
        d="M32 11Q34 30 49 32 34 34 32 53 30 34 15 32 30 30 32 11Z"
        fill="currentColor"
      />
      <path d="M32 22 36 32 32 42 28 32Z" stroke="none" fill="#fff" />
      <path d="M1 32H11M53 32H63" />
    </svg>
  );
}

type Issue = {
  date: string;
  participants: number;
  serial: number;
  copies: number;
  firstOwner: string | null;
};
type Labels = Record<
  | "title"
  | "edition"
  | "date"
  | "participants"
  | "firstOwner"
  | "serial"
  | "copies"
  | "price"
  | "bids",
  string
>;
export function CertificateView({
  rarity,
  labels,
  english,
  compact,
  auction,
  note
}: {
  rarity: string;
  labels: Labels;
  english: boolean;
  compact: boolean;
  auction:
    Issue | { date: string; participants: number; bids: number; price: number };
  note?: string;
}) {
  const date = new Intl.DateTimeFormat(english ? "en-GB" : "fr-FR", {
    dateStyle: compact ? "short" : "long",
    ...("bids" in auction && { timeStyle: "short" }),
    timeZone: "Europe/Paris"
  }).format(new Date(auction.date));
  return (
    <section
      className={compact ? `${s.certificate} ${s.compact}` : s.certificate}
      data-history={"bids" in auction ? "" : undefined}
      data-rarity={rarity}
      aria-label={labels.title}
    >
      <div className={s.heading}>
        <Emblem />
        <div>
          <p>{labels.title}</p>
          <h4>{labels.edition}</h4>
        </div>
      </div>
      <dl className={s.facts}>
        <div>
          <dt>{labels.date}</dt>
          <dd>
            <time dateTime={auction.date}>{date}</time>
          </dd>
        </div>
        <div>
          <dt>{labels.participants}</dt>
          <dd>{auction.participants}</dd>
        </div>
        <div>
          {"bids" in auction ? (
            <>
              <dt>{labels.bids}</dt>
              <dd>{auction.bids}</dd>
            </>
          ) : (
            <>
              <dt>{labels.firstOwner}</dt>
              <dd>{auction.firstOwner}</dd>
            </>
          )}
        </div>
      </dl>
      <div className={s.registry}>
        {"price" in auction ? (
          <>
            <span>{labels.price}</span>
            <div className={s.price}>
              <Karas amount={auction.price} />
            </div>
          </>
        ) : (
          <>
            <strong>
              {labels.serial} {String(auction.serial).padStart(3, "0")}
            </strong>
            <span>
              <b>{auction.copies}</b> {labels.copies}
            </span>
          </>
        )}
      </div>
      {note && <small>{note}</small>}
    </section>
  );
}

export default function LiveCertificate({
  id,
  rarity,
  compact
}: {
  id: string;
  rarity: string;
  compact: boolean;
}) {
  const t = useTranslations("collectionShared.certificate");
  const [issue, setIssue] = useState<Issue | null>();
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let active = true;
    async function load() {
      const { data, error } = await createClient().rpc(
        "get_mystery_certificate",
        { p_instance_id: id }
      );
      if (active) setIssue(error || !data ? null : data);
    }
    void load().catch(() => {
      if (active) setIssue(null);
    });
    return () => {
      active = false;
    };
  }, [id, attempt]);
  if (issue === null)
    return (
      <button
        type="button"
        className="yk-button"
        onClick={() => {
          setIssue(undefined);
          retry(n => n + 1);
        }}
      >
        {t("retry")}
      </button>
    );
  if (!issue)
    return (
      <div role="status" className="text-sm text-ink-2">
        {t("loading")}
      </div>
    );
  return <IssuedCertificate compact={compact} rarity={rarity} issue={issue} />;
}

export function IssuedCertificate({
  compact,
  rarity,
  issue,
  note
}: {
  compact: boolean;
  rarity: string;
  issue: Issue;
  note?: string;
}) {
  const t = useTranslations("collectionShared.certificate");
  const locale = useLocale();
  return (
    <CertificateView
      note={note}
      compact={compact}
      english={locale === "en"}
      rarity={rarity}
      auction={{ ...issue, firstOwner: issue.firstOwner || t("deleted") }}
      labels={{
        title: t("title"),
        edition: t("edition"),
        date: t("date"),
        participants: t("participants"),
        firstOwner: t("firstOwner"),
        serial: t("serial"),
        copies: t("copies", { count: issue.copies }),
        price: t("price"),
        bids: t("bids")
      }}
    />
  );
}
