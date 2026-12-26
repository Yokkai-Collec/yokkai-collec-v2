"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { watchMysteryDeadline } from "@/lib/ui/visible-polling";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Topbar } from "@/components/topbar";
import { YokaiCard } from "@/components/yokai-card";
import { SpectatorNotice } from "@/components/mystery-v2/finale";
import { BidForm } from "@/components/mystery-v2/bid-form";
import { AuctionStage } from "@/components/mystery-v2/stage";
import { Icon } from "@/components/mystery-v2/art";
import {
  AuctionPanels,
  ParticipantAvatars
} from "@/components/mystery-v2/auction-panels";
import roomStyles from "@/components/mystery-v2/auction-room.module.css";
import {
  AuctionGuide,
  GuideButton,
  isGuideTopic,
  type GuideTopic
} from "@/components/mystery-v2/guide";
import { useDemoChat } from "./discussion";
import { AuctionRoom } from "@/components/auction-player-link";
import MysteryAnnouncement from "@/components/mystery-v2/announcement";
import {
  start,
  odds,
  me,
  bid,
  tick,
  skipTo,
  finalePhase,
  finaleScenes,
  previewFinale,
  type FinaleScene,
  time,
  balance,
  demoBidder,
  players,
  clues,
  durationSeconds,
  editions,
  frequencies,
  pickEdition,
  specialThreshold,
  choiceThreshold,
  windTiers,
  shinyLimit,
  shinyRate,
  shinyTiers,
  nextMisses,
  drawCard,
  withParticipants,
  prizes,
  type Edition,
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
import { Dialog } from "./ui";
import { RecentWins } from "./history";
import "@/styles/mystery-v2.css";
import styles from "./auction-room.module.css";
import {
  AuctionClues,
  RateDetails,
  Milestones,
  ShinyDetails,
  ShinyHint,
  ShinyMeter
} from "@/components/mystery-v2/ui";

const popups = {
  sim: "simTitle",
  choices: "choices",
  copy: "copyTitle",
  edition: "edition",
  pity: "pity",
  chance: "chance"
} as const;
type Popup = keyof typeof popups | GuideTopic;
function rollAuction() {
  return {
    rolls: Array.from({ length: 6 }, () => Math.random()),
    id: Math.random().toString(36).slice(2),
    fallback: Math.random() < 0.5 ? 0 : 1
  };
}
function settlePreview(auction: Auction, draw: ReturnType<typeof rollAuction>) {
  const rates = odds(auction);
  recordReveal(
    {
      single: !rates.doubleChoice,
      id: draw.id,
      winner: auction.bids[0].player,
      price: auction.bids[0].amount,
      edition: auction.edition,
      ...drawCard(rates, draw.rolls),
      fallback: draw.fallback,
      closedAt: auction.closesAt
    },
    auction
  );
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
    auction.scheduledEndsAt ??= auction.closesAt;
    // A tab opened before Second Wind only saved three rolls.
    while (draw.rolls.length < 6) draw.rolls.push(Math.random());
    const resumed = tick(auction, Date.now());
    if (resumed.seconds === 0) {
      settlePreview(auction, draw);
    } else return { auction: resumed, draw };
  } catch {
    // The preview also works without browser storage.
  }
}

export function MysteryPreview({
  initialVerified,
  initialEdition,
  initialScene,
  openAnnouncement,
  openGuide
}: {
  initialVerified: boolean;
  initialEdition: Edition;
  initialScene?: FinaleScene;
  openAnnouncement?: boolean;
  openGuide: boolean;
}) {
  const locale = useLocale();
  const router = useRouter();
  const switchPreview = () =>
    router.replace(
      `?lang=${locale}&verified=${initialVerified ? 0 : 1}&edition=${a.edition}`
    );
  const t = useTranslations("mysteryV2");
  const event = useTranslations("mysteryAuction");
  const fmt = useFormatter();
  const [a, set] = useState(() =>
    initialScene
      ? previewFinale(initialScene, initialEdition, 19, initialVerified)
      : {
          ...start(initialEdition),
          discordVerified: initialVerified
        }
  );
  const [round, setRound] = useState(0);
  const chat = useDemoChat(
    round,
    a.discordVerified && a.joined && a.seconds > 0
  );
  const [popup, show] = useState<Popup | undefined>(
    openGuide ? "rules" : undefined
  );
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
    if (initialScene) return;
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
  }, [initialVerified, initialScene]);
  const { count, seconds, edition, discordVerified, bids, joined } = a;
  const extended = a.closesAt > a.scheduledEndsAt;
  const phase = finalePhase(seconds, extended);
  const locked = phase === "locked" || phase === "sudden";
  const spectator = locked && !joined;
  const legendary = edition === "legendary";
  const rates = odds(a);
  const { lr, shiny, doubleChoice } = rates;
  const lead = bids[0],
    ahead = lead.player === me,
    ended = seconds === 0;
  const leadingBidder = demoBidder(lead.player);
  const clock = ended
    ? undefined
    : {
        seconds,
        text: time(seconds),
        sudden: phase === "sudden",
        now: a.closesAt - seconds * 1000
      };
  const offers = bids.map(({ player, amount, at }) => ({
    ...demoBidder(player),
    id: String(amount),
    amount,
    mine: player === me,
    time: "",
    createdAt: new Date(a.scheduledEndsAt - at * 1000).toISOString()
  }));
  const leader = ahead ? t("you") : leadingBidder.name;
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
  const committed = ahead ? lead.amount : 0;
  const available = balance - committed;
  const pct = (n: number) =>
    fmt.number(n / 100, { style: "percent", maximumFractionDigits: 2 });
  const rateLabel = t(legendary ? "shinyLR" : "lr");
  const currentRate = pct(legendary ? shiny : lr);
  const nextClue = clues.find(s => seconds > s);
  const [categoryAt, licenseAt] = clues;
  const waitForClue = (at: number) =>
    seconds > at ? t("in", { time: time(seconds - at) }) : undefined;
  const {
    rarity: frontRarity,
    shiny: isShiny,
    secondWindFrom
  } = drawCard(rates, draw.rolls);
  useEffect(() => {
    if (ended) settlePreview(a, draw);
  }, [ended, a, draw]);
  useEffect(() => {
    if (!ahead || ended || initialScene) return;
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
  }, [ahead, ended, a, draw, initialScene]);
  // Keep the settled draw tied to its opening counter. Only the next round uses the new odds.
  const misses = ended ? nextMisses(edition, a.misses, isShiny) : a.misses;
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    if (ended) return;
    const update = () => {
      const now = Date.now();
      set(old => tick(old, now));
    };
    const cancelReveal = watchMysteryDeadline(
      new Date(a.closesAt).toISOString(),
      async () => {
        update();
        return true;
      }
    );
    const timer = setInterval(update, 1000);
    document.addEventListener("visibilitychange", update);
    return () => {
      cancelReveal();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [ended, a.closesAt]);
  function restart(e = edition, beginning = false) {
    setRound(value => value + 1);
    const fresh = {
      ...start(e, misses, beginning ? durationSeconds : undefined),
      discordVerified
    };
    set(
      beginning
        ? {
            ...fresh,
            count: 1,
            bids: [{ player: 0, amount: 50, at: durationSeconds }]
          }
        : fresh
    );
    setExtra(10);
    setDraw(rollAuction());
    show(undefined);
  }
  function simulateFinale(scene: FinaleScene) {
    setRound(value => value + 1);
    set(previewFinale(scene, edition, misses, discordVerified, count));
    setExtra(10);
    setDraw(rollAuction());
    show(undefined);
    panel.current?.scrollIntoView({ block: "nearest" });
  }
  function skip(to: number, current = a) {
    set(skipTo(current, to));
    show(undefined);
    if (!to) panel.current?.scrollIntoView({ block: "nearest" });
  }
  function previewWind(upgrade: "SSR" | "LR") {
    // Demo only. Reuse the normal settlement path with a guaranteed eligible draw.
    const eligible = withParticipants(
      a,
      Math.max(windTiers[0].players, a.count)
    );
    setDraw(old => ({
      ...old,
      rolls: [0.99, 0.99, 0.99, 0, 0, upgrade === "SSR" ? 0 : 0.99]
    }));
    skip(0, eligible);
  }
  function previewChoice(watch = false, target = choiceThreshold) {
    if (!watch && (!discordVerified || spectator)) return;
    const winning = watch
      ? ahead
        ? bid(a, lead.amount + 50, 0)
        : a
      : ahead
        ? a
        : bid(a, lead.amount + 10);
    skip(0, withParticipants(winning, Math.max(target, winning.count)));
  }
  const challenger = locked
    ? bids.find(b => b.player !== me && b.player !== lead.player)?.player
    : (lead.player + 1) % players.length;
  function compete() {
    if (challenger === undefined) return;
    set(bid(a, lead.amount + 50, challenger));
    setExtra(10);
    show(undefined);
  }
  const title = (key: keyof typeof popups) => t(popups[key]);
  return (
    <AuctionRoom className="mv-root" adapter={chat.preview}>
      {openAnnouncement && (
        <MysteryAnnouncement preview edition={edition} count={count} />
      )}
      <Topbar
        view="events"
        name="Bbdou"
        preview
        karas={available}
        notifications={[]}
      />
      <main className={`mv-main ${roomStyles.main}`} id="main-content">
        <header className="mv-title">
          <div className="yk-mystery-event-intro">
            <p className="yk-mystery-event-eyebrow">
              <Icon name="cards" size={16} />
              {event("dailySchedule")}
            </p>
            <div className="mv-heading">
              <h1>{event("title")}</h1>
              <GuideButton open={() => show("rules")} />
              <button
                className="mv-sim"
                aria-label={t("sim")}
                onClick={() => show("sim")}
              >
                <Icon name="tune" />
                <span>{t("sim")}</span>
              </button>
            </div>
          </div>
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
          rate={shinyRate(misses)}
          legendary={legendary}
          ended={ended}
          open={() => show("pity")}
        >
          <ShinyHint misses={misses} active={legendary && !ended} />
        </ShinyMeter>
        <div className={`mv-grid ${roomStyles.room}`}>
          <AuctionStage
            panelRef={panel}
            secondWindFrom={ended ? secondWindFrom : null}
            edition={edition}
            clock={clock}
            phase={phase}
            joined={joined}
            count={count}
            rates={rates}
            show={show}
            result={
              reveal ? (
                <RevealCards item={reveal} now={now} />
              ) : (
                <div className="mv-card" key="result">
                  <div className="mv-first">
                    <YokaiCard
                      name={cards[0].name}
                      rarity={frontRarity}
                      shiny={isShiny}
                      image={"/assets/" + cards[0].image}
                      anime={series}
                      category="ANIME/MANGA"
                      imageLoading="eager"
                    />
                  </div>
                </div>
              )
            }
          >
            {reveal ? (
              <RevealStatus item={reveal} now={now} />
            ) : ended ? (
              <div className="mv-result" role="status">
                <Icon name="crown" size={24} />
                <b>{ahead ? t("youWon") : t("won", { name: leader })}</b>
              </div>
            ) : (
              <AuctionClues
                category={seconds <= categoryAt ? "Anime / Manga" : null}
                license={seconds <= licenseAt ? series : null}
                extended={extended}
                categoryWait={waitForClue(categoryAt)}
                licenseWait={waitForClue(licenseAt)}
              />
            )}
          </AuctionStage>
          <AuctionPanels
            key={round}
            auctionId="mystery-v2-demo"
            winner={leadingBidder.name}
            status={ahead ? "leading" : joined ? "outbid" : undefined}
            amount={lead.amount}
            history={offers}
            bidCount={bids.length}
            spectator={spectator}
            chatAdapter={chat}
            liveLabel={t("local")}
            clock={clock}
          >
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
            ) : spectator ? (
              <SpectatorNotice />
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
            ) : (
              <BidForm
                value={total ? String(total) : ""}
                minimum={lead.amount + 10}
                balance={available}
                committed={committed}
                onChange={value => setExtra(Number(value) - lead.amount)}
                onSubmit={() => {
                  set(bid(a, total));
                  setExtra(10);
                }}
                outbid={joined && !ahead}
              />
            )}
          </AuctionPanels>
        </div>
        <Milestones
          avatars={<ParticipantAvatars bids={offers} />}
          count={count}
          edition={edition}
          show={show}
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

      {isGuideTopic(popup) && (
        <AuctionGuide
          edition={edition}
          count={count}
          initialTopic={popup}
          close={() => show(undefined)}
        />
      )}
      {popup && !isGuideTopic(popup) && (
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
              <ShinyDetails rate={shinyRate(misses)} />
              <button className="mv-outline" onClick={() => show("sim")}>
                <Icon name="tune" />
                {t("sim")}
              </button>
            </>
          )}
          {popup === "chance" && (
            <RateDetails edition={edition} rates={rates} />
          )}
          {popup === "sim" && (
            <>
              <p>{t("simBody")}</p>
              <section className={styles.finaleScenes}>
                <h3>
                  <Icon name="clock" size={17} />
                  {t("finale.simTitle")}
                </h3>
                <p>{t("finale.simHint")}</p>
                <div>
                  {finaleScenes.map(scene => (
                    <button
                      className="mv-outline"
                      key={scene}
                      disabled={
                        !discordVerified &&
                        (scene === "finalist" || scene === "lastMinute")
                      }
                      data-scene={scene}
                      onClick={() => simulateFinale(scene)}
                    >
                      <Icon
                        name={
                          scene === "sudden"
                            ? "flame"
                            : scene === "highBid"
                              ? "gavel"
                              : scene === "spectator"
                                ? "lock"
                                : scene === "finalist"
                                  ? "check"
                                  : "clock"
                        }
                        size={16}
                      />
                      {t("finale.scenes." + scene)}
                    </button>
                  ))}
                </div>
                {!ended && seconds > 5 && seconds <= 60 && (
                  <button className="mv-outline" onClick={() => skip(5)}>
                    <Icon name="fast" />
                    {t("finale.lastFive")}
                  </button>
                )}
              </section>
              <button className="mv-option" onClick={() => show("edition")}>
                <Icon name="cards" />
                <span>{t("edition")}</span>
                <Icon name="right" />
              </button>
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
                  {edition === "classic" && !rates.special && (
                    <div className="mv-wind-info">
                      <b>
                        <Icon name="bolt" />
                        {t("secondWind")}
                      </b>
                      <p>{t("testWind")}</p>
                      <div className="mv-time-jumps">
                        <button
                          className="mv-outline"
                          onClick={() => previewWind("SSR")}
                        >
                          {rates.baseR ? "R" : "SR"}
                          <Icon name="arrow" /> SSR
                        </button>
                        <button
                          className="mv-outline"
                          onClick={() => previewWind("LR")}
                        >
                          {rates.baseR ? "R" : "SR"}
                          <Icon name="arrow" /> LR
                        </button>
                      </div>
                    </div>
                  )}
                  <button
                    className="mv-outline"
                    disabled={
                      spectator ||
                      !discordVerified ||
                      (!ahead && lead.amount + 10 > balance)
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
                        spectator ||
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
                    disabled={locked}
                    aria-label={t("simulateCount")}
                    onChange={e =>
                      set(withParticipants(a, Number(e.target.value)))
                    }
                  />
                  <div className="mv-quick">
                    {[1, 10, 25].map(n => (
                      <button
                        key={n}
                        disabled={locked || count >= 150}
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
                  <button
                    className="mv-outline"
                    disabled={challenger === undefined}
                    onClick={compete}
                  >
                    <Icon name="gavel" />
                    {t("other")}
                  </button>
                  <h3>{t("timeLabel")}</h3>
                  <div className="mv-time-jumps">
                    {[5, 1].map(minutes => (
                      <button
                        key={minutes}
                        className="mv-outline"
                        disabled={seconds <= minutes * 60}
                        onClick={() => skip(minutes * 60)}
                      >
                        <Icon name="clock" size={16} />
                        {t("timeJump", { minutes })}
                      </button>
                    ))}
                  </div>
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
                <span>{t("start")}</span>
                {time(durationSeconds)}
              </button>
              <button className="mv-option" onClick={() => restart()}>
                <Icon name="reset" />
                <span>{t("reset")}</span>01:24:37
              </button>
            </>
          )}
        </Dialog>
      )}
    </AuctionRoom>
  );
}
