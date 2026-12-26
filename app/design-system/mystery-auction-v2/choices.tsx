import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { YokaiCard } from "@/components/yokai-card";
import { Icon } from "@/components/mystery-v2/art";
import { EditionLabel, SpecialFrame } from "@/components/mystery-edition";
import { Avatar } from "./ui";
import {
  type Auction,
  nextMisses,
  shinyLimit,
  specialThreshold,
  type Edition,
  type drawCard,
  me,
  players,
  prizes,
  time
} from "./simulation";

export type Reveal = ReturnType<typeof drawCard> & {
  id: string;
  edition: Edition;
  winner: number;
  price: number;
  fallback: number;
  closedAt: number;
  single?: boolean;
  special?: boolean;
  participants?: number;
  transfer?: { owner: number; method: "sale" | "trade" };
  selected?: number;
  nextShinyMisses?: number;
  expired?: boolean;
};

const windowMs = 48 * 60 * 60 * 1000;
const key = "yokkai.mystery-v2.demo.choices.v1";
let memory: string | undefined;
function snapshot() {
  try {
    return memory ?? localStorage.getItem(key) ?? "[]";
  } catch {
    return memory ?? "[]";
  }
}
function parse(raw: string): Reveal[] {
  try {
    const data = JSON.parse(raw);
    return Array.isArray(data)
      ? data.filter(
          r =>
            r &&
            Object.hasOwn(prizes, r.edition) &&
            (r.winner === me || players[r.winner]) &&
            (!r.transfer ||
              (Number.isInteger(r.transfer.owner) &&
                players[r.transfer.owner] &&
                ["sale", "trade"].includes(r.transfer.method))) &&
            (r.participants === undefined ||
              (Number.isInteger(r.participants) && r.participants >= 0)) &&
            Number.isFinite(r.closedAt) &&
            [0, 1].includes(r.fallback) &&
            [undefined, 0, 1].includes(r.selected)
        )
      : [];
  } catch {
    return [];
  }
}
function subscribe(update: () => void) {
  window.addEventListener("storage", update);
  window.addEventListener(key, update);
  return () => {
    window.removeEventListener("storage", update);
    window.removeEventListener(key, update);
  };
}
function save(items: Reveal[]) {
  const raw = JSON.stringify(items);
  try {
    localStorage.setItem(key, raw);
    memory = undefined;
  } catch {
    memory = raw;
  }
  window.dispatchEvent(new Event(key));
}

export function remaining(item: Reveal, now: number) {
  return item.expired
    ? 0
    : Math.max(0, Math.ceil((item.closedAt + windowMs - now) / 1000));
}
export function retained(item: Reveal, now: number) {
  if (item.single) return 0;
  return item.selected ?? (remaining(item, now) ? undefined : item.fallback);
}
// Both online and offline closes write the same result. Never advance on a
// reload or a later card choice, and keep old demo histories readable.
export function restoredShinyMisses() {
  const value = parse(snapshot())[0]?.nextShinyMisses;
  return value !== undefined &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= shinyLimit
    ? value
    : undefined;
}

export function recordReveal(reveal: Reveal, auction: Auction) {
  const list = parse(snapshot());
  if (list.some(it => it.id === reveal.id)) return;
  save([
    {
      ...reveal,
      nextShinyMisses: nextMisses(
        auction.edition,
        auction.misses,
        reveal.shiny
      ),
      special: auction.count >= specialThreshold,
      participants: auction.count
    },
    ...list.filter(
      (it, i) =>
        it.special || i < 25 || retained(it, reveal.closedAt) === undefined
    )
  ]);
}
function simulateTransfer(id: string, method: "sale" | "trade") {
  const items = parse(snapshot());
  const item = items.find(it => it.id === id);
  if (
    !item?.special ||
    item.winner !== me ||
    retained(item, Date.now()) === undefined
  )
    return;
  // Follow the same copy through successive simulated owners. The auction
  // result (including its original winner and award time) stays untouched.
  const previous = item.transfer?.owner ?? me;
  item.transfer = { owner: (previous + 1) % players.length, method };
  save(items);
}

function origin(item: Reveal) {
  return {
    closedAt: new Date(item.closedAt).toISOString(),
    participants: item.participants ?? null
  };
}

export function CopySummary({
  item,
  open
}: {
  item: Reveal;
  open?: () => void;
}) {
  const t = useTranslations("mysteryV2");
  return (
    <>
      <EditionLabel origin={origin(item)} />
      {open && (
        <button className="mv-outline mv-view-copy" onClick={open}>
          <Icon name="diamond" size={18} />
          {t("viewCopy")}
          <Icon name="right" size={15} />
        </button>
      )}
    </>
  );
}

export function SpecialCopy({ item, now }: { item: Reveal; now: number }) {
  const t = useTranslations("mysteryV2");
  const kept = retained(item, now);
  if (!item.special || kept === undefined) return null;
  const { cards, series } = prizes[item.edition];
  const card = cards[kept];
  const owner = item.transfer?.owner ?? item.winner;
  const name = owner === me ? t("you") : players[owner][0];
  return (
    <section className="mv-copy">
      <div className="mv-copy-art">
        <YokaiCard
          name={card.name}
          image={"/assets/" + card.image}
          category="ANIME/MANGA"
          anime={series}
          shiny={item.shiny}
          rarity={item.rarity}
          mysteryEdition={origin(item)}
          imageLoading="eager"
        />
      </div>
      <CopySummary item={item} />
      <div className="mv-copy-owner" role="status">
        <Avatar index={owner} />
        <div>
          <small>{t("copyOwner")}</small>
          <b>{name}</b>
        </div>
        {item.transfer && (
          <span>
            {t(item.transfer.method === "sale" ? "soldCopy" : "tradedCopy")}
          </span>
        )}
      </div>
      {item.winner === me && (
        <>
          <div className="mv-copy-actions">
            <button
              className="mv-outline"
              onClick={() => simulateTransfer(item.id, "sale")}
            >
              {t("testSale")}
            </button>
            <button
              className="mv-outline"
              onClick={() => simulateTransfer(item.id, "trade")}
            >
              {t("testTrade")}
            </button>
          </div>
          <p>{t("copyDemo")}</p>
        </>
      )}
    </section>
  );
}

export function resolveReveal(
  id: string,
  action: 0 | 1 | "expire" | "opponent"
) {
  const items = parse(snapshot());
  const item = items.find(it => it.id === id);
  if (!item || retained(item, Date.now()) !== undefined) return;
  if (action === "expire") item.expired = true;
  else if (action === "opponent" && item.winner !== me)
    item.selected = item.fallback;
  else if (typeof action === "number" && item.winner === me)
    item.selected = action;
  else return;
  save(items);
}
export function pendingOnReturn() {
  const now = Date.now();
  return parse(snapshot()).find(
    it => it.winner === me && retained(it, now) === undefined
  );
}
export function useReveals() {
  const raw = useSyncExternalStore(subscribe, snapshot, () => "[]");
  const items = useMemo(() => parse(raw), [raw]);
  const [now, setNow] = useState(() => Date.now());
  const pending = items.some(item => retained(item, now) === undefined);
  useEffect(() => {
    if (!pending) return;
    const update = () => setNow(Date.now());
    const timer = window.setInterval(update, 1000);
    window.addEventListener("focus", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [pending]);
  return { items, now };
}

export function RevealCards({ item, now }: { item: Reveal; now: number }) {
  const t = useTranslations("mysteryV2");
  const { cards, series } = prizes[item.edition];
  const kept = retained(item, now);
  const mine = item.winner === me;
  return (
    <div
      className="mv-picks"
      role="group"
      aria-label={t(item.special ? "specialGoal" : "goal75")}
    >
      {cards.map((card, i) => (
        <div
          className="mv-pick"
          key={card.name}
          data-choice={
            kept === undefined ? "open" : kept === i ? "kept" : "passed"
          }
        >
          <div className="mv-pick-face">
            <YokaiCard
              name={card.name}
              rarity={item.rarity}
              shiny={item.shiny}
              image={"/assets/" + card.image}
              anime={series}
              category="ANIME/MANGA"
              imageLoading="eager"
            />
            {item.special && (kept === undefined || kept === i) && (
              <SpecialFrame />
            )}
          </div>
          {kept === undefined && mine && (
            <button
              className="mv-primary"
              onClick={() => resolveReveal(item.id, i === 0 ? 0 : 1)}
              aria-label={t("keepCard", { name: card.name })}
            >
              <Icon name="check" size={16} />
              {t("keep")}
            </button>
          )}
          {kept === i && (
            <span className="mv-picked" aria-label={t("retained")} role="img">
              <Icon name="check" size={20} />
            </span>
          )}
        </div>
      ))}
    </div>
  );
}
export function RevealStatus({ item, now }: { item: Reveal; now: number }) {
  const t = useTranslations("mysteryV2");
  const fmt = useFormatter();
  const kept = retained(item, now);
  const mine = item.winner === me;
  const name = mine ? t("you") : players[item.winner][0];
  return (
    <div className="mv-result mv-outcome" role="status">
      <b>
        <Icon name="crown" size={19} />
        {t(mine ? "myVictory" : "theirVictory", {
          name,
          amount: fmt.number(item.price)
        })}
      </b>
      <small>
        {kept === undefined
          ? t(mine ? "chooseOne" : "waitingFor", { name })
          : t(
              item.selected === undefined
                ? "autoKept"
                : mine
                  ? "myPick"
                  : "theirPick",
              { name, card: prizes[item.edition].cards[kept].name }
            )}
      </small>
    </div>
  );
}
export function ChoiceDeadline({ item, now }: { item: Reveal; now: number }) {
  const t = useTranslations("mysteryV2");
  return (
    <div className="mv-deadline">
      <div>
        <Icon name="clock" size={16} />
        {t("choiceTime")}{" "}
        <strong role="timer">
          {time(Math.min(windowMs / 1000, remaining(item, now)))}
        </strong>
      </div>
      <p>{t(item.winner === me ? "choiceExpiry" : "publicExpiry")}</p>
    </div>
  );
}
