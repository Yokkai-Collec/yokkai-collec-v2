"use client";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties
} from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Topbar } from "@/components/topbar";
import { MysteryCardBack } from "@/components/event-scene";
import { YokaiCard } from "@/components/yokai-card";
import { Icon, Orbit } from "./art";
import { AuctionDiscussion } from "./discussion";
import {
  start,
  odds,
  me,
  bid,
  tick,
  time,
  balance,
  players,
  clues,
  editions,
  frequencies,
  pickEdition,
  goals,
  bonusGoals,
  specialThreshold,
  choiceThreshold,
  shinyLimit,
  shinyRate,
  shinyTiers,
  nextMisses,
  drawCard,
  withParticipants,
  prizes,
  type Auction
} from "./simulation";
import {
  ChoiceDeadline,
  CopySummary,
  SpecialCopy,
  RevealCards,
  RevealStatus,
  recordReveal,
  restoredShinyMisses,
  retained,
  useReveals,
  resolveReveal,
  pendingOnReturn
} from "./choices";
import { Avatar, Dialog, Gold } from "./ui";
import { RecentWins } from "./history";
import "./preview.css";

const popups = {
  sim: "simTitle",
  rules: "rules",
  history: "history",
  choices: "choices",
  copy: "copyTitle",
  edition: "edition",
  details: "details",
  pity: "pity",
  chance: "chance"
} as const;
type Popup = keyof typeof popups;
function Feed({ auction, all = false }: { auction: Auction; all?: boolean }) {
  const t = useTranslations("mysteryV2");
  return (
    <ol className="mv-feed">
      {auction.bids
        .slice(0, all ? undefined : 3)
        .map(({ amount, player, at }, i) => {
          const elapsed = at - auction.seconds;
          const age =
            elapsed < 60
              ? elapsed + " s"
              : elapsed < 3600
                ? Math.floor(elapsed / 60) + " min"
                : Math.floor(elapsed / 3600) + " h";
          return (
            <li key={amount}>
              <Avatar index={player} />
              <b>{player === me ? t("you") : players[player][0]}</b>
              {i === 0 && <Icon name="crown" size={15} />}
              <span>{elapsed < 2 ? t("now") : t("ago", { time: age })}</span>
              <Gold amount={amount} />
            </li>
          );
        })}
    </ol>
  );
}

function ShinyHint({ misses, active }: { misses: number; active: boolean }) {
  const t = useTranslations("mysteryV2");
  const next = shinyTiers.find(tier => tier.misses > misses);
  if (!next) return t(active ? "guaranteeNow" : "guaranteeNext");
  if (active && next.misses - misses === 1) {
    return next.misses === shinyLimit
      ? t("oneLeft")
      : t("riseNext", { rate: next.rate });
  }
  return t("nextTier", { n: next.misses - misses, rate: next.rate });
}

function ShinyMeter({
  misses,
  legendary,
  ended,
  open
}: {
  misses: number;
  legendary: boolean;
  ended: boolean;
  open: () => void;
}) {
  const t = useTranslations("mysteryV2");
  const active = legendary && !ended;
  const rate = shinyRate(misses);
  const fmt = useFormatter();
  return (
    <section className="mv-box mv-pity" aria-live="polite">
      <div className="mv-meter-title">
        <Icon name="spark" size={22} />
        <b>{t(active ? "thisLegendary" : "nextLegendary")}</b>
        <button className="mv-info" onClick={open} aria-label={t("pity")}>
          <Icon name="info" size={17} />
        </button>
      </div>
      <p>
        <ShinyHint misses={misses} active={active} />
      </p>
      <ol className="mv-shiny-rates" aria-label={t("pity")}>
        {shinyTiers.map(tier => (
          <li
            key={tier.rate}
            aria-current={rate === tier.rate ? "step" : undefined}
          >
            {fmt.number(tier.rate / 100, { style: "percent" })}
          </li>
        ))}
      </ol>
    </section>
  );
}

function SpecialEdition() {
  const t = useTranslations("mysteryV2");
  return (
    <div className="mv-special-note" role="status">
      <Icon name="diamond" size={28} />
      <div>
        <b>{t("specialUnlocked")}</b>
        <p>{t("specialDescription")}</p>
      </div>
    </div>
  );
}

function Milestones({
  count,
  goals,
  goalLabel,
  open
}: {
  count: number;
  goals: readonly number[];
  goalLabel: (threshold: number) => string;
  open: () => void;
}) {
  const t = useTranslations("mysteryV2");
  const next = goals.find(n => n > count);
  const current = next ? goals.indexOf(next) : goals.length;
  const previous = goals[current - 1] ?? 0;
  const progress = next
    ? Math.max(0, current - 1 + (count - previous) / (next - previous))
    : goals.length - 1;
  return (
    <section className="mv-box mv-community">
      <div className="mv-row">
        <h2>
          <Icon name="group" size={22} />
          {t("community")}
          <button className="mv-info" onClick={open} aria-label={t("details")}>
            <Icon name="info" size={17} />
          </button>
        </h2>
        <div className="mv-crowd">
          <span>
            {[0, 1, 2].map(n => (
              <Avatar key={n} index={n} />
            ))}
          </span>
          {t("participants", { n: count })}
        </div>
      </div>
      <div
        className="mv-track"
        role="list"
        style={{ "--goal-count": goals.length } as CSSProperties}
      >
        <div className="mv-line">
          <i style={{ width: (100 * progress) / (goals.length - 1) + "%" }} />
        </div>
        {goals.map(goal => (
          <div
            role="listitem"
            key={goal}
            className={
              "mv-node " +
              (goal <= count ? "mv-past" : goal === next ? "mv-next" : "")
            }
          >
            <span className="mv-marker">
              {goal === specialThreshold ? (
                <Icon name="diamond" size={21} />
              ) : goal <= count ? (
                <Icon name="check" size={19} />
              ) : goal === next ? (
                <Icon name="spark" size={20} />
              ) : (
                <Icon
                  name={goal === choiceThreshold ? "cards" : "lock"}
                  size={16}
                />
              )}
            </span>
            <b>{goalLabel(goal)}</b>
            <small>
              <Icon name="group" size={13} />
              {goal}
            </small>
            <span className="sr-only">
              {goal <= count ? t("unlocked") : t("locked")}
            </span>
          </div>
        ))}
      </div>
      {next ? (
        <div className="mv-goal-note" aria-live="polite">
          <span>{t("more", { n: next - count })}</span>
          <Icon name="arrow" size={16} />
          <b>{goalLabel(next)}</b>
        </div>
      ) : (
        <SpecialEdition />
      )}
    </section>
  );
}

function rollAuction() {
  return {
    rolls: [Math.random(), Math.random(), Math.random()],
    id: Math.random().toString(36).slice(2),
    fallback: Math.random() < 0.5 ? 0 : 1
  };
}
const offlineKey = "yokkai.mystery-v2.demo.leading.v1";
function resumeBid() {
  try {
    const raw = localStorage.getItem(offlineKey);
    if (!raw) return;
    localStorage.removeItem(offlineKey);
    const {
      auction,
      draw
    }: { auction: Auction; draw: ReturnType<typeof rollAuction> } =
      JSON.parse(raw);
    if (
      auction.discordVerified !== true ||
      auction.bids[0].player !== me ||
      !Object.hasOwn(prizes, auction.edition) ||
      !Number.isFinite(auction.closesAt) ||
      !Array.isArray(draw.rolls)
    )
      return;
    const resumed = tick(auction, Date.now());
    if (resumed.seconds === 0) {
      recordReveal(
        {
          single: !odds(auction).doubleChoice,
          id: draw.id,
          winner: me,
          price: auction.bids[0].amount,
          edition: auction.edition,
          ...drawCard(odds(auction), draw.rolls),
          fallback: draw.fallback,
          closedAt: auction.closesAt
        },
        auction
      );
    } else return { auction: resumed, draw };
  } catch {
    // The preview also works without browser storage.
  }
}

export function MysteryPreview({
  initialVerified
}: {
  initialVerified: boolean;
}) {
  const locale = useLocale();
  const router = useRouter();
  const switchPreview = () =>
    router.replace(`?lang=${locale}&verified=${initialVerified ? 0 : 1}`);
  const t = useTranslations("mysteryV2");
  const event = useTranslations("mysteryAuction");
  const fmt = useFormatter();
  const [a, set] = useState(() => ({
    ...start(),
    discordVerified: initialVerified
  }));
  const [round, setRound] = useState(0);
  const [popup, show] = useState<Popup>();
  const [extra, setExtra] = useState(10);
  const { items: history, now } = useReveals();
  const results = initialVerified
    ? history
    : history.filter(item => item.winner !== me);
  const items = results.filter(it => !it.single);
  const [viewId, view] = useState<string>();
  const openChoice = useCallback((id: string) => {
    view(id);
    show("choices");
  }, []);
  const archived = items.find(it => it.id === viewId) ?? items[0];
  const waiting = items.filter(
    it => it.winner === me && retained(it, now) === undefined
  );
  const [draw, setDraw] = useState(rollAuction);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const resumed = initialVerified ? resumeBid() : undefined;
      if (resumed) {
        set(resumed.auction);
        setDraw(resumed.draw);
      } else {
        const saved = restoredShinyMisses();
        if (saved !== undefined)
          set(current => ({ ...current, misses: saved }));
      }
      if (!initialVerified) return;
      const pending = pendingOnReturn();
      if (!pending) return;
      view(pending.id);
      show("choices");
    });
    return () => cancelAnimationFrame(frame);
  }, [initialVerified]);
  const { count, seconds, edition, discordVerified, bids, joined } = a;
  const legendary = edition === "legendary";
  const milestones = legendary ? bonusGoals : goals;
  const rates = odds(a);
  const { lr, shiny, minimum, doubleChoice, ssrIfNotLr } = rates;
  const lead = bids[0],
    ahead = lead.player === me,
    ended = seconds === 0;
  const leader = ahead ? t("you") : players[lead.player][0];
  const { series, cards } = prizes[edition];
  const reveal = items.find(it => it.id === draw.id);
  const pending = reveal && retained(reveal, now) === undefined;
  const simulation = popup === "choices" ? archived : reveal;
  const controls = simulation && retained(simulation, now) === undefined && (
    <div className="mv-tests">
      {simulation.winner !== me && (
        <button
          className="mv-outline"
          onClick={() => {
            resolveReveal(simulation.id, "opponent");
            if (popup === "sim") show(undefined);
          }}
        >
          <Icon name="cards" />
          {t("simulatePick", { name: players[simulation.winner][0] })}
        </button>
      )}
      <button
        className="mv-outline"
        onClick={() => {
          resolveReveal(simulation.id, "expire");
          if (popup === "sim") show(undefined);
        }}
      >
        <Icon name="fast" />
        {t("expireChoice")}
      </button>
    </div>
  );
  const total = lead.amount + extra;
  const invalid =
    total > balance
      ? t("over")
      : extra < 10 || !Number.isSafeInteger(total)
        ? t("under", { n: lead.amount + 10 })
        : "";
  const pct = (n: number) =>
    fmt.number(n / 100, { style: "percent", maximumFractionDigits: 2 });
  const guaranteed = minimum === "LR";
  const rateLabel = t(legendary ? "shinyLR" : "lr");
  const currentRate = pct(legendary ? shiny : lr);
  const baseLR = odds({ ...a, count: 0 }).lr;
  const breakdown =
    !legendary && lr > baseLR
      ? t("lrBreakdown", { base: pct(baseLR), points: lr - baseLR })
      : null;
  function goalLabel(threshold: number) {
    if (threshold === choiceThreshold) return t("goal75");
    if (threshold === specialThreshold)
      return t(legendary ? "specialGoal" : "specialSsrGoal");
    return t("lrGoal", { lr: pct(odds({ ...a, count: threshold }).lr) });
  }
  const nextClue = clues.find(s => seconds > s);
  const { rarity: frontRarity, shiny: isShiny } = drawCard(rates, draw.rolls);
  useEffect(() => {
    if (ended) {
      recordReveal(
        {
          single: !doubleChoice,
          id: draw.id,
          winner: lead.player,
          price: lead.amount,
          edition,
          rarity: frontRarity,
          shiny: isShiny,
          fallback: draw.fallback,
          closedAt: a.closesAt
        },
        a
      );
    }
  }, [ended, doubleChoice, draw, lead, edition, frontRarity, isShiny, a]);
  useEffect(() => {
    if (!ahead || ended) return;
    const remember = (e: PageTransitionEvent) => {
      if (e.persisted) return;
      try {
        localStorage.setItem(offlineKey, JSON.stringify({ auction: a, draw }));
      } catch {
        /* No storage in private mode. */
      }
    };
    window.addEventListener("pagehide", remember);
    return () => window.removeEventListener("pagehide", remember);
  }, [ahead, ended, a, draw]);
  // Keep the settled draw tied to its opening counter. Only the next round uses the new odds.
  const misses = ended ? nextMisses(edition, a.misses, isShiny) : a.misses;
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    if (ended) return;
    const update = () => {
      const now = Date.now();
      set(old => tick(old, now));
    };
    const timer = setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [ended]);
  function restart(e = edition, beginning = false) {
    setRound(value => value + 1);
    const fresh = {
      ...start(e, misses, beginning ? 25200 : undefined),
      discordVerified
    };
    set(
      beginning
        ? {
            ...fresh,
            count: 1,
            bids: [{ player: 0, amount: 50, at: 25200 }]
          }
        : fresh
    );
    setExtra(10);
    setDraw(rollAuction());
    show(undefined);
  }
  function skip(to: number) {
    const closesAt = Date.now() + to * 1000;
    set(old => ({
      ...old,
      seconds: Math.min(to, old.seconds),
      closesAt: Math.min(closesAt, old.closesAt)
    }));
    show(undefined);
    if (!to) panel.current?.scrollIntoView({ block: "nearest" });
  }
  function previewChoice(spectator = false, target = choiceThreshold) {
    if (!spectator && !discordVerified) return;
    set(old => {
      const winning = spectator
        ? old.bids[0].player === me
          ? bid(old, old.bids[0].amount + 50, 0)
          : old
        : old.bids[0].player === me
          ? old
          : bid(old, old.bids[0].amount + 10);
      return withParticipants(winning, Math.max(target, winning.count));
    });
    skip(0);
  }
  function compete() {
    set(old =>
      bid(
        old,
        old.bids[0].amount + 50,
        (old.bids[0].player + 1) % players.length
      )
    );
    setExtra(10);
    show(undefined);
  }
  const title = (key: Popup) => t(popups[key]);
  const info = (key: Popup) => (
    <button
      className="mv-info"
      aria-label={title(key)}
      onClick={() => show(key)}
    >
      <Icon name="info" size={17} />
    </button>
  );
  return (
    <div className="mv-root">
      <Topbar
        view="events"
        name="Bbdou"
        preview
        karas={balance - (ahead ? lead.amount : 0)}
        notifications={[]}
      />
      <main className="mv-main" id="main-content">
        <header className="mv-title">
          <div className="yk-mystery-event-intro">
            <p className="yk-mystery-event-eyebrow">
              <Icon name="cards" size={16} />
              {event("dailyEvent")}
            </p>
            <div className="mv-heading">
              <h1>{event("title")}</h1>
              {info("rules")}
            </div>
          </div>
          <button
            className="mv-sim"
            aria-label={t("sim")}
            onClick={() => show("sim")}
          >
            <Icon name="tune" />
            <span>{t("sim")}</span>
          </button>
        </header>
        {waiting.length > 0 && (
          <button
            className="mv-notice mv-box"
            onClick={() => openChoice(waiting[0].id)}
          >
            <Icon name="gift" size={20} />
            <b>{t("pendingCount", { n: waiting.length })}</b>
            <span>{t("claim")}</span>
            <Icon name="right" size={16} />
          </button>
        )}
        <ShinyMeter
          misses={misses}
          legendary={legendary}
          ended={ended}
          open={() => show("pity")}
        />
        <div className="mv-grid">
          <section
            ref={panel}
            className={
              "mv-stage mv-box mv-" + edition + (ended ? " mv-finished" : "")
            }
          >
            <div className="yk-event-card-foil" aria-hidden="true">
              <i />
              <i />
              <i />
            </div>
            <Orbit />
            <div className="mv-stage-head">
              <div>
                <button className="mv-edition" onClick={() => show("edition")}>
                  <Icon
                    name={edition === "legendary" ? "crown" : "spark"}
                    size={19}
                  />
                  {t(edition)}
                  <Icon name="down" size={15} />
                </button>
                {!legendary && (
                  <p>
                    {breakdown
                      ? t("minimum", { rarity: minimum })
                      : t(edition + "Text")}
                  </p>
                )}
              </div>
              <button
                className="mv-chance"
                aria-live="polite"
                aria-atomic="true"
                onClick={() => show("chance")}
              >
                <span>
                  {ended && legendary ? t("drawRate") : rateLabel}
                  <Icon name="info" size={13} />
                </span>
                <strong key={currentRate}>{currentRate}</strong>
                {breakdown && <small>{breakdown}</small>}
              </button>
            </div>
            <div className="mv-art">
              <div className="mv-floor" />
              {reveal ? (
                <RevealCards item={reveal} now={now} />
              ) : (
                <div
                  className={
                    "mv-card" + (doubleChoice && !ended ? " mv-double" : "")
                  }
                  key={String(ended) + edition}
                >
                  {doubleChoice && !ended && (
                    <div className="mv-second">
                      <MysteryCardBack />
                    </div>
                  )}
                  <div className="mv-first">
                    {ended ? (
                      <YokaiCard
                        name={cards[0].name}
                        rarity={frontRarity}
                        shiny={isShiny}
                        image={"/assets/" + cards[0].image}
                        anime={series}
                        category="ANIME/MANGA"
                        imageLoading="eager"
                      />
                    ) : (
                      <MysteryCardBack />
                    )}
                  </div>
                </div>
              )}
            </div>
            {reveal ? (
              <RevealStatus item={reveal} now={now} />
            ) : ended ? (
              <div className="mv-result" role="status">
                <Icon name="crown" size={24} />
                <b>{ahead ? t("youWon") : t("won", { name: leader })}</b>
              </div>
            ) : (
              <div className="mv-clues">
                {clues.map((s, i) => {
                  const visible = seconds <= s || (i === 2 && guaranteed);
                  return (
                    <div key={s} className={visible ? "mv-shown" : ""}>
                      <Icon
                        name={
                          visible
                            ? i === 0
                              ? "layers"
                              : i === 1
                                ? "book"
                                : "spark"
                            : "lock"
                        }
                        size={20}
                      />
                      <div>
                        <span>{t(["category", "license", "rarity"][i])}</span>
                        <b>
                          {visible
                            ? [
                                "Anime / Manga",
                                series,
                                guaranteed
                                  ? t("guaranteed")
                                  : t("minimum", { rarity: minimum })
                              ][i]
                            : t("in", { time: time(seconds - s) })}
                        </b>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
          <section className="mv-box mv-auction">
            <div className="mv-row mv-head">
              <h2>
                <Icon name="gavel" size={21} />
                {t(ended ? "winner" : "leader")}
              </h2>
              <span className={ended ? "mv-status" : "mv-status mv-live"}>
                <i />
                {t(ended ? "done" : "local")}
              </span>
            </div>
            <div className="mv-row mv-high">
              <div>
                <Gold amount={lead.amount} />
                <div className="mv-leader">
                  <Avatar index={lead.player} />
                  {leader}
                  <Icon name="crown" size={15} />
                </div>
              </div>
              {!ended && (
                <div className="mv-count">
                  <span>
                    <Icon name="clock" size={14} />
                    {t("ends")}
                  </span>
                  <b>{time(seconds)}</b>
                </div>
              )}
            </div>
            {ended ? (
              <div className="mv-bid">
                {legendary && (
                  <p className="mv-settled">
                    {t(isShiny ? "resetShiny" : "advanceShiny", {
                      rate: pct(shinyRate(misses))
                    })}
                  </p>
                )}
                {pending && <ChoiceDeadline item={reveal} now={now} />}
                {reveal?.special && !pending && (
                  <CopySummary
                    item={reveal}
                    open={() => {
                      view(reveal.id);
                      show("copy");
                    }}
                  />
                )}
                {pending && (
                  <button className="mv-outline" onClick={() => show("sim")}>
                    <Icon name="tune" />
                    {t("testOutcome")}
                  </button>
                )}
                <button className="mv-primary" onClick={() => restart()}>
                  <Icon name="reset" />
                  {t("tryAgain")}
                </button>
              </div>
            ) : !discordVerified ? (
              <div className="mv-verification">
                <b>
                  <Icon name="lock" size={17} />
                  {t("verificationTitle")}
                </b>
                <p>{t("verificationRule")}</p>
                <button className="mv-outline" onClick={switchPreview}>
                  {t("previewVerified")}
                </button>
              </div>
            ) : ahead ? (
              <div className="mv-bid">
                <div className="mv-ahead">
                  <Icon name="check" />
                  {t("ahead")}
                </div>
                <button className="mv-outline" onClick={compete}>
                  <Icon name="fast" />
                  {t("other")}
                </button>
              </div>
            ) : (
              <form
                className="mv-bid"
                onSubmit={e => {
                  e.preventDefault();
                  if (!invalid) {
                    set(old => bid(old, total));
                    setExtra(10);
                  }
                }}
              >
                <div className="mv-entry">
                  <button
                    className="mv-icon"
                    type="button"
                    aria-label={t("decrease")}
                    disabled={extra <= 10}
                    onClick={() => setExtra(extra - 10)}
                  >
                    <Icon name="minus" />
                  </button>
                  <label>
                    <i className="yk-karas-gem" />
                    <input
                      aria-label={t("yourBid")}
                      inputMode="numeric"
                      autoComplete="off"
                      value={total || ""}
                      onFocus={e => e.target.select()}
                      onChange={e => {
                        const val = e.target.value.replace(/\s/g, "");
                        if (/^\d{0,7}$/.test(val))
                          setExtra(Number(val) - lead.amount);
                      }}
                    />
                  </label>
                  <button
                    className="mv-icon"
                    type="button"
                    aria-label={t("increase", { n: 10 })}
                    onClick={() => setExtra(extra + 10)}
                  >
                    <Icon name="plus" />
                  </button>
                </div>
                <div className="mv-quick">
                  {[50, 100, 500].map(n => (
                    <button
                      type="button"
                      key={n}
                      disabled={total + n > balance}
                      onClick={() => setExtra(extra + n)}
                    >
                      +{n}
                    </button>
                  ))}
                </div>
                <button className="mv-primary" disabled={!!invalid}>
                  <Icon name="gavel" size={20} />
                  {t("bid")}
                  <span>·</span>
                  {fmt.number(total)} Karas
                </button>
                {(invalid || joined) && (
                  <p className="mv-error" role="status">
                    {invalid || t("outbid")}
                  </p>
                )}
              </form>
            )}
            <AuctionDiscussion
              key={round}
              joined={discordVerified && joined}
              ended={ended && !(pending && joined)}
              bidCount={bids.length}
            >
              <div className="mv-recent">
                <div className="mv-row">
                  <h3>{t("recent")}</h3>
                  <button onClick={() => show("history")}>
                    {t("seeAll")}
                    <Icon name="right" size={13} />
                  </button>
                </div>
                <Feed auction={a} />
              </div>
            </AuctionDiscussion>
          </section>
        </div>
        <Milestones
          count={count}
          goals={milestones}
          goalLabel={goalLabel}
          open={() => show("details")}
        />
        <RecentWins results={results} now={now} openChoice={openChoice} />
        <footer className="mv-row mv-demo">
          <span>{t("demo")}</span>
          <button onClick={() => show("sim")}>
            <Icon name="tune" size={16} />
            {t("simTitle")}
          </button>
        </footer>
      </main>

      {popup && (
        <Dialog key={popup} title={title(popup)} close={() => show(undefined)}>
          {popup === "copy" && archived && (
            <SpecialCopy item={archived} now={now} />
          )}
          {popup === "choices" && archived && (
            <>
              <RevealStatus item={archived} now={now} />
              <RevealCards item={archived} now={now} />
              {archived.special && (
                <CopySummary
                  item={archived}
                  open={
                    retained(archived, now) === undefined
                      ? undefined
                      : () => show("copy")
                  }
                />
              )}
              {retained(archived, now) === undefined && (
                <ChoiceDeadline item={archived} now={now} />
              )}
              {controls}
              {items.length > 1 && (
                <div className="mv-archive">
                  {items.map(it => (
                    <button
                      className="mv-option"
                      key={it.id}
                      aria-pressed={archived.id === it.id}
                      onClick={event => {
                        view(it.id);
                        event.currentTarget.closest("dialog")?.scrollTo(0, 0);
                      }}
                    >
                      <Icon
                        name={
                          retained(it, now) === undefined ? "clock" : "check"
                        }
                      />
                      <span>
                        <b>
                          {it.winner === me ? t("you") : players[it.winner][0]}{" "}
                          · {prizes[it.edition].series}
                        </b>
                        <small>
                          {fmt.dateTime(it.closedAt, {
                            day: "2-digit",
                            month: "short",
                            hour: "2-digit",
                            minute: "2-digit"
                          })}{" "}
                          · {fmt.number(it.price)} Karas
                        </small>
                      </span>
                      <Icon name="right" />
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
          {popup === "history" && <Feed auction={a} all />}
          {popup === "rules" && (
            <>
              <p>{t("simBody")}</p>
              {[
                "verificationRule",
                "rules1",
                "rules2",
                "rules3",
                "ssrRule",
                "legendaryOdds",
                "shinyRule",
                "bonus",
                "choiceRules",
                "specialRule"
              ].map(k => (
                <p key={k}>{t(k)}</p>
              ))}
            </>
          )}
          {popup === "edition" && (
            <>
              <p>{t("frequency")}</p>
              <p>{t("resetNote")}</p>
              {editions.map(e => (
                <button
                  key={e}
                  className="mv-option"
                  aria-pressed={e === edition}
                  onClick={() => (e === edition ? show(undefined) : restart(e))}
                >
                  <Icon
                    name={
                      e === "legendary"
                        ? "crown"
                        : e === "premium"
                          ? "spark"
                          : "layers"
                    }
                  />
                  <span>
                    <b>{t(e)}</b>
                    <small>{t(e + "Text")}</small>
                  </span>
                  <strong>{pct(frequencies[e])}</strong>
                  <Icon name={e === edition ? "check" : "right"} />
                </button>
              ))}
              <button
                className="mv-outline"
                onClick={() => restart(pickEdition(Math.random()))}
              >
                <Icon name="spark" />
                {t("randomEdition")}
              </button>
            </>
          )}
          {popup === "pity" && (
            <>
              <p>{t("legendaryOdds")}</p>
              {shinyTiers.map((tier, i) => {
                const end = (shinyTiers[i + 1]?.misses ?? shinyLimit + 1) - 1;
                const current = misses >= tier.misses && misses <= end;
                return (
                  <div
                    key={tier.misses}
                    className="mv-row mv-tier"
                    aria-current={current ? "step" : undefined}
                  >
                    <b>
                      {tier.misses === end
                        ? t("singleMiss", { n: tier.misses })
                        : t("range", { from: tier.misses, to: end })}
                    </b>
                    <strong>{pct(tier.rate)}</strong>
                  </div>
                );
              })}
              <p>{t("otherEditions")}</p>
              <button className="mv-outline" onClick={() => show("sim")}>
                <Icon name="tune" />
                {t("sim")}
              </button>
            </>
          )}
          {popup === "chance" && (
            <>
              <div className="mv-row">
                <b>{t("lr")}</b>
                <strong>{pct(lr)}</strong>
              </div>
              {breakdown && <p>{breakdown}</p>}
              {guaranteed ? (
                <div className="mv-row">
                  <b>{t("shinyLR")}</b>
                  <strong>{pct(shiny)}</strong>
                </div>
              ) : (
                <>
                  <div className="mv-row">
                    <b>{t("ssrChance")}</b>
                    <strong>{pct((1 - lr / 100) * ssrIfNotLr)}</strong>
                  </div>
                  <p>{t("ssrRule")}</p>
                </>
              )}
              <p>{t(edition === "legendary" ? "legendaryOdds" : "rules3")}</p>
              <p>{t("shinyRule")}</p>
              <p>{t("bonus")}</p>
              <p>{t("choiceRules")}</p>
              <p>{t("specialRule")}</p>
            </>
          )}
          {popup === "details" && (
            <>
              <p>{t("progress")}</p>
              {!legendary && (
                <>
                  <p>{t("lrTiers")}</p>
                  <p>{t("ssrRule")}</p>
                </>
              )}
              {milestones.map(n => (
                <div key={n} className="mv-line-item">
                  <Icon name={count >= n ? "check" : "lock"} />
                  <b>{goalLabel(n)}</b>
                  <small>{t("participants", { n })}</small>
                </div>
              ))}
              <p>{t("bonus")}</p>
              <p>{t("choiceRules")}</p>
              <p>{t("specialRule")}</p>
            </>
          )}
          {popup === "sim" && (
            <>
              <p>{t("simBody")}</p>
              {pending && ahead && (
                <button
                  className="mv-outline"
                  onClick={() => {
                    view(reveal.id);
                    show("choices");
                  }}
                >
                  <Icon name="gift" />
                  {t("returnChoice")}
                </button>
              )}
              {controls}
              <a
                className="mv-option"
                href="/design-system/evolution-preview?special=lr"
              >
                <Icon name="diamond" />
                <span>{t("testFusion")}</span>
                <Icon name="right" />
              </a>
              <button className="mv-option" onClick={switchPreview}>
                <Icon name={discordVerified ? "lock" : "check"} />
                <span>
                  {t(discordVerified ? "previewUnverified" : "previewVerified")}
                </span>
                <Icon name="right" />
              </button>
              {!ended && (
                <>
                  <button
                    className="mv-outline"
                    disabled={
                      !discordVerified || (!ahead && lead.amount + 10 > balance)
                    }
                    onClick={() => previewChoice()}
                  >
                    <Icon name="cards" />
                    {t("testChoice")}
                  </button>
                  <button
                    className="mv-outline"
                    onClick={() => previewChoice(true)}
                  >
                    <Icon name="group" />
                    {t("testOthers")}
                  </button>
                  <button
                    className="mv-outline mv-special-test"
                    onClick={() =>
                      previewChoice(
                        !discordVerified ||
                          (!ahead && lead.amount + 10 > balance),
                        specialThreshold
                      )
                    }
                  >
                    <Icon name="diamond" />
                    {t("testSpecial")}
                  </button>
                  <div className="mv-row">
                    <h3>{t("participants", { n: count })}</h3>
                    <span>
                      {rateLabel} · {currentRate}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={new Set(bids.map(b => b.player)).size}
                    max={Math.max(150, count)}
                    value={count}
                    aria-label={t("simulateCount")}
                    onChange={e =>
                      set(withParticipants(a, Number(e.target.value)))
                    }
                  />
                  <div className="mv-quick">
                    {[1, 10, 25].map(n => (
                      <button
                        key={n}
                        disabled={count >= 150}
                        onClick={() =>
                          set(withParticipants(a, Math.min(count + n, 150)))
                        }
                      >
                        +{n}
                      </button>
                    ))}
                  </div>
                  <div className="mv-row">
                    <h3>{t("pity")}</h3>
                    <span>{pct(shinyRate(a.misses))}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={shinyLimit}
                    value={a.misses}
                    aria-valuetext={pct(shinyRate(a.misses))}
                    aria-label={t("pity")}
                    onChange={e =>
                      set({ ...a, misses: Number(e.target.value) })
                    }
                  />
                  <div className="mv-quick mv-presets">
                    {shinyTiers.map(tier => (
                      <button
                        key={tier.rate}
                        aria-pressed={shinyRate(a.misses) === tier.rate}
                        onClick={() => set({ ...a, misses: tier.misses })}
                      >
                        {pct(tier.rate)}
                      </button>
                    ))}
                  </div>
                  <p>
                    <ShinyHint misses={a.misses} active={legendary} />
                  </p>
                  <button className="mv-outline" onClick={compete}>
                    <Icon name="gavel" />
                    {t("other")}
                  </button>
                  <h3>{t("timeLabel")}</h3>
                  {nextClue && (
                    <button
                      className="mv-option"
                      onClick={() => skip(nextClue)}
                    >
                      <Icon name="fast" />
                      <span>
                        <b>{t("step")}</b>
                        <small>{t("stage" + clues.indexOf(nextClue))}</small>
                      </span>
                      <Icon name="right" />
                    </button>
                  )}
                  <button className="mv-primary" onClick={() => skip(0)}>
                    <Icon name="spark" />
                    {t(doubleChoice ? "revealChoice" : "reveal")}
                  </button>
                </>
              )}
              <button
                className="mv-option"
                onClick={() => restart(edition, true)}
              >
                <Icon name="reset" />
                <span>{t("start")}</span>07:00:00
              </button>
              <button className="mv-option" onClick={() => restart()}>
                <Icon name="reset" />
                <span>{t("reset")}</span>01:24:37
              </button>
            </>
          )}
        </Dialog>
      )}
    </div>
  );
}
