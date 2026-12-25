import type { CollectedCard } from "@/lib/data/cards";
import { CertificateView } from "@/components/mystery-cards/certificate";
import type fr from "../fr.json";
import { editions, personalEditions } from "./editions";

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
  return (
    <CertificateView
      rarity={card.rarity}
      labels={labels}
      english={english}
      compact={compact}
      auction={auction}
      note={history ? labels.historical : labels.demo}
    />
  );
}
