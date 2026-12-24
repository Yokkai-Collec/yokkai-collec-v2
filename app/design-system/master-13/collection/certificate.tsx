import type { CollectedCard } from "@/lib/data/cards";
import { Karas } from "@/components/ui";
import type fr from "../fr.json";
import { editions, personalEditions } from "./editions";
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

export function Certificate({
  card,
  labels,
  english,
  compact = false,
  history
}: {
  card: CollectedCard;
  labels: typeof fr.certificate;
  english: boolean;
  compact?: boolean;
  history?: { date: string; participants: number; bids: number; price: number };
}) {
  const auction =
    history ??
    (card.instanceId.startsWith("demo-mystery-abdou-")
      ? personalEditions
      : editions)[card.name];
  if (!auction) return null;
  const date = new Intl.DateTimeFormat(english ? "en-GB" : "fr-FR", {
    dateStyle: compact ? "short" : "long",
    ...(history && { timeStyle: "short" }),
    timeZone: "Europe/Paris"
  }).format(new Date(auction.date));
  return (
    <section
      className={compact ? `${s.certificate} ${s.compact}` : s.certificate}
      data-history={history ? "" : undefined}
      data-rarity={card.rarity}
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
      <small>{history ? labels.historical : labels.demo}</small>
    </section>
  );
}
