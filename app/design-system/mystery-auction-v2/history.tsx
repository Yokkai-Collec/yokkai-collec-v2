import { memo, useState, type CSSProperties } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { CardShell } from "@/components/card-shell";
import type { CollectedCard } from "@/lib/data/cards";
import { YokaiCard, type YokaiCardProps } from "@/components/yokai-card";
import { Icon } from "@/components/mystery-v2/art";
import { SpecialFrame } from "@/components/mystery-edition";
import { retained, type Reveal } from "./choices";
import { demoBidder, me, prizes, type Edition } from "./simulation";
import { Dialog, useHistoryColumns } from "@/components/mystery-v2/ui";
import { WinningBid } from "@/components/mystery-v2/winning-bid";

type Win = Pick<
  Reveal,
  "id" | "closedAt" | "edition" | "winner" | "price" | "special"
> & {
  card: YokaiCardProps;
  double?: boolean;
};

function example(
  name: string,
  anime: string,
  image: string,
  rarity: Reveal["rarity"],
  winner: number,
  price: number,
  edition: Edition = "classic",
  category = "ANIME/MANGA",
  shiny = false
) {
  return {
    edition,
    winner,
    price,
    card: { name, anime, image: "/assets/" + image, rarity, category, shiny }
  };
}

// Fictional results for past daily auctions, independent of the live auction.
const examples: Win[] = [
  example(
    "Satoru Gojo",
    "Jujutsu Kaisen",
    "landing/gojou.webp",
    "LR",
    1,
    4850,
    "premium"
  ),
  example(
    "Aokiji Kuzan",
    "One Piece",
    "premium-examples/bbdou-card-9.png",
    "SSR",
    3,
    1260
  ),
  example("Guts", "Berserk", "events/blackout/cards/guts.webp", "SR", 0, 810),
  example(
    "Omni-Man",
    "Invincible",
    "premium-examples/bbdou-card-2.png",
    "LR",
    5,
    6240,
    "legendary",
    "COMICS",
    true
  ),
  example(
    "Evelynn",
    "K/DA",
    "premium-examples/bbdou-card-8.png",
    "SSR",
    2,
    1920,
    "premium",
    "VIDEO GAMES"
  ),
  example(
    "Sasuke Uchiha",
    "Naruto",
    "events/blackout/cards/sasuke-uchiha.webp",
    "R",
    4,
    570
  ),
  example(
    "Taiga Kagami",
    "Kuroko’s Basket",
    "premium-examples/bbdou-card-6.png",
    "SSR",
    2,
    1470
  ),
  example(
    "Roy Mustang",
    "Fullmetal Alchemist",
    "premium-examples/bbdou-card-5.png",
    "LR",
    0,
    5610,
    "premium"
  ),
  example(
    "Ken Kaneki",
    "Tokyo Ghoul",
    "events/blackout/cards/ken-kaneki.webp",
    "SR",
    5,
    890
  ),
  example(
    "Anissa",
    "Invincible",
    "premium-examples/bbdou-card-10.jpeg",
    "SSR",
    3,
    1670,
    "classic",
    "COMICS"
  ),
  example(
    "Ichigo Kurosaki",
    "Bleach",
    "events/blackout/cards/ichigo-kurosaki.webp",
    "R",
    4,
    640
  ),
  example(
    "Madara Uchiha",
    "Naruto",
    "premium-examples/bbdou-card-1.png",
    "LR",
    1,
    3970
  ),
  example(
    "Ryomen Sukuna",
    "Jujutsu Kaisen",
    "events/blackout/cards/ryomen-sukuna.webp",
    "SR",
    3,
    980,
    "premium"
  ),
  example(
    "Roronoa Zoro",
    "One Piece",
    "events/blackout/cards/roronoa-zoro.webp",
    "R",
    0,
    450
  ),
  example(
    "Hiromi Higuruma",
    "Jujutsu Kaisen",
    "premium-examples/bbdou-card-7.png",
    "SSR",
    5,
    1310
  ),
  example(
    "Levi Ackerman",
    "Attack on Titan",
    "landing/levi.webp",
    "LR",
    1,
    4120,
    "premium"
  ),
  example(
    "Sung Jinwoo",
    "Solo Leveling",
    "events/blackout/cards/sung-jinwoo.webp",
    "SR",
    4,
    950
  ),
  example(
    "Goku Black",
    "Dragon Ball Super",
    "events/blackout/cards/goku-black.webp",
    "R",
    2,
    510
  )
].map((win, i) => ({
  ...win,
  id: "example-" + i,
  closedAt: Date.UTC(2026, 11, 22 - i, 20) // 21:00 in Paris in December
}));

// The public profiles in the demo show the same cards as the auction history.
export function demoWinnings(player: number): CollectedCard[] {
  return examples
    .filter(win => win.winner === player)
    .map(({ id, closedAt, card }) => ({
      id,
      instanceId: id,
      name: card.name,
      category: card.category,
      rarity: card.rarity,
      anime: card.anime,
      image: card.image ?? "",
      catalogueImage: card.image ?? "",
      customImageUrl: null,
      obtainedAt: new Date(closedAt).toISOString(),
      shiny: !!card.shiny,
      isEvolved: false,
      isFirstOwner: true,
      folderId: null
    }));
}

function settledWins(results: Reveal[], now: number): Win[] {
  return results.flatMap(item => {
    const index = retained(item, now);
    if (index === undefined) return [];
    const { cards, series } = prizes[item.edition];
    const card = cards[index];
    return [
      {
        ...item,
        double: !item.single,
        card: {
          name: card.name,
          image: "/assets/" + card.image,
          anime: series,
          category: "ANIME/MANGA",
          rarity: item.rarity,
          shiny: item.shiny
        }
      }
    ];
  });
}

function DemoWinningBid({ win }: { win: Win }) {
  return (
    <WinningBid
      winner={{ ...demoBidder(win.winner), mine: win.winner === me }}
      amount={win.price}
    />
  );
}

export const RecentWins = memo(function RecentWins({
  results,
  now,
  openChoice
}: {
  results: Reveal[];
  now: number;
  openChoice: (id: string) => void;
}) {
  const event = useTranslations("mysteryAuction");
  const t = useTranslations("mysteryV2");
  const fmt = useFormatter();
  const columns = useHistoryColumns();
  const [rows, setRows] = useState(1);
  const limit = rows * columns;
  const [selected, select] = useState<Win>();
  const wins = [...settledWins(results, now), ...examples];
  const date = (win: Win) =>
    fmt.dateTime(win.closedAt, {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Europe/Paris"
    });
  return (
    <section
      className="mv-wins mv-box"
      id="mystery-history"
      aria-labelledby="mystery-history-title"
    >
      <div className="mv-row">
        <h2 id="mystery-history-title">
          <Icon name="history" size={21} />
          {event("historyTitle")}
        </h2>
        <span className="mv-status">{t("demoResults")}</span>
      </div>
      <p>{event("historyDescription")}</p>
      <ul
        className="mv-win-grid"
        id="mv-win-grid"
        style={{ "--mv-columns": columns } as CSSProperties}
      >
        {wins.slice(0, limit).map(win => (
          <li key={win.id} className="mv-win">
            <button
              className="mv-win-open"
              aria-haspopup="dialog"
              aria-label={event("historyResult", {
                name: win.special
                  ? win.card.name + " · " + t("specialGoal")
                  : win.card.name,
                date: date(win)
              })}
              onClick={() => (win.double ? openChoice(win.id) : select(win))}
            >
              <CardShell>
                <YokaiCard {...win.card} />
                {win.special && <SpecialFrame />}
              </CardShell>
            </button>
            <DemoWinningBid win={win} />
            <time dateTime={new Date(win.closedAt).toISOString()}>
              {date(win)} <Icon name="right" size={14} />
            </time>
          </li>
        ))}
      </ul>
      <div className="mv-win-actions">
        {limit < wins.length && (
          <button
            className="mv-outline mv-win-more"
            aria-controls="mv-win-grid"
            onClick={() => setRows(n => n + 1)}
          >
            {t("moreCards")} <Icon name="down" size={16} />
          </button>
        )}
        {rows > 1 && (
          <button
            className="mv-outline mv-win-collapse"
            aria-controls="mv-win-grid"
            onClick={e => {
              setRows(1);
              e.currentTarget
                .closest("section")
                ?.scrollIntoView({ block: "start" });
            }}
          >
            {t("collapseWins")} <Icon name="down" size={16} />
          </button>
        )}
      </div>
      {selected && (
        <Dialog title={event("resultTitle")} close={() => select(undefined)}>
          <div className="mv-win-detail">
            <div className="mv-win-card">
              <YokaiCard {...selected.card} imageLoading="eager" />
            </div>
            <strong>{selected.card.name}</strong>
            <p>
              {t(selected.edition)} · {date(selected)}
            </p>
            <DemoWinningBid win={selected} />
          </div>
        </Dialog>
      )}
    </section>
  );
});
