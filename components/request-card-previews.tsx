import Image from "next/image";
import type { NotificationItem } from "@/lib/notification-item";
import { cardRarityLabel } from "@/lib/ui/card-rarity-label";

export default function RequestCardPreviews({
  item
}: {
  item: NotificationItem;
}) {
  const cards = item.requestCards;
  if (!cards?.length) return null;
  const more = (item.requestCount ?? 0) - cards.length;
  return (
    <span className="yk-notification-cards">
      {cards.map((card, index) => {
        const label = `${card.name} · ${cardRarityLabel(card.rarity, card.shiny, card.isEvolved)}`;
        const bucket = process.env.NEXT_PUBLIC_SUPABASE_URL;
        const optimize =
          card.image.startsWith("/") ||
          (bucket?.startsWith("https://") &&
            card.image.startsWith(
              `${bucket}/storage/v1/object/public/card-images/`
            ));
        return (
          <span
            key={card.image + index}
            title={label}
            style={{
              borderColor: `var(--color-rarity-${card.rarity.toLowerCase()})`
            }}
          >
            <Image
              src={card.image}
              alt={label}
              width={42}
              height={59}
              unoptimized={!optimize}
              onError={event => {
                event.currentTarget.hidden = true;
              }}
            />
            <span aria-hidden="true">{card.name.slice(0, 2)}</span>
          </span>
        );
      })}
      {more > 0 && <span aria-hidden="true">+{more}</span>}
    </span>
  );
}
