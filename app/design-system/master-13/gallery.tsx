"use client";

import Image from "next/image";
import { InfinitySymbol } from "@/components/infinity-symbol";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode
} from "react";
import { formatLicenseName } from "@/lib/ui/license-name";
import "@/styles/cards.css";
import "./solstice.css";
import s from "./frames.module.css";
import { Signature } from "./signature";
import palettes from "./palettes.json";
import type fr from "./fr.json";

type Labels = typeof fr;
type Palette = (typeof palettes)[number];
type Card = Pick<Palette, "name" | "image" | "anime" | "category" | "rarity">;
const tiers = [
  "tier12",
  "tier11",
  "tier9",
  "tier6",
  "tier5",
  "tier8",
  "tier3",
  "tier7",
  "tier10",
  "tier1",
  "tier2",
  "tier4",
  "tier0"
] as const;
const storageKey = "yokkai.mystery-v2.preview.master13";
function metal({ colors }: Palette) {
  return Object.fromEntries(
    Object.entries(colors).map(([key, value]) => ["--" + key, value])
  ) as CSSProperties;
}

const stops = [0, 20, 40, 62, 100];
const duration = 8600;
const categoryStart = 12;
const seriesStart = 32;
const rarityStart = 54;
const nameStart = 89;

function useReveal() {
  const [progress, setProgress] = useState(0);
  const [playing, setPlaying] = useState(false);
  const start = useRef(0);

  function seek(position: number) {
    setPlaying(false);
    setProgress(position);
  }

  function toggle() {
    if (playing) return setPlaying(false);
    start.current = progress === 100 ? 0 : progress;
    setProgress(start.current);
    setPlaying(true);
  }

  useEffect(() => {
    if (!playing) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;
    const began = performance.now();
    let frame: number;
    function tick(now: number) {
      const value = Math.min(
        100,
        start.current + ((now - began) * 100) / duration
      );
      setProgress(
        reduced
          ? (stops.findLast(p => p <= value) ?? 0)
          : Math.round(value * 2) / 2
      );
      if (value >= 100) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  return { progress, playing, toggle, seek };
}

function RevealControls({
  controls,
  labels: t
}: {
  controls: ReturnType<typeof useReveal>;
  labels: Labels;
}) {
  const { playing, progress, toggle, seek } = controls;
  const stage = stops.findLastIndex(position => position <= progress);
  return (
    <div className={s.player}>
      <div className={s.timeline}>
        <input
          type="range"
          min="0"
          max="100"
          step="0.5"
          value={progress}
          style={{ "--progress": progress + "%" } as CSSProperties}
          aria-label={t.timeline}
          aria-valuetext={t.stages[stage] + " · " + Math.round(progress) + "%"}
          onChange={event => seek(event.currentTarget.valueAsNumber)}
        />
        <div>
          {t.stages.map((label, i) => (
            <button
              type="button"
              key={label}
              aria-current={stage === i ? "step" : undefined}
              onClick={() => seek(stops[i])}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <button type="button" className={s.play} onClick={toggle}>
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="currentColor"
          aria-hidden="true"
        >
          {playing ? (
            <path d="M5 4h5v16H5zm9 0h5v16h-5z" />
          ) : progress === 100 ? (
            <path
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
              d="M3 4v6h6M3.3 10a9 9 0 1 1 .5 6"
            />
          ) : (
            <path d="M6 4a1 1 0 0 1 1.5-.85l13 8a1 1 0 0 1 0 1.7l-13 8A1 1 0 0 1 6 20z" />
          )}
        </svg>
        {playing
          ? t.stop
          : progress === 100
            ? t.replay
            : progress
              ? t.continue
              : t.play}
      </button>
    </div>
  );
}

// All layers use the same timeline so scrubbing backwards also hides clues.
function phase(progress: number, from: number, to: number) {
  const x = Math.max(0, Math.min(1, (progress - from) / (to - from)));
  return x * x * (3 - 2 * x);
}
function revealStyle(
  progress: number,
  inCollection: boolean,
  signature: boolean
) {
  const fade = (from: number, to: number) => phase(progress, from, to);
  // The guided preview waits for the clues. On hover the seal responds immediately.
  const art = inCollection ? progress : Math.max(0, (progress - 62) / 0.38);
  const open = phase(art, 8, 92);
  return {
    "--mist": 1 - phase(art, 32, 90),
    "--erosion": signature ? phase(art, 1, 29) * 124 + "%" : undefined,
    "--reveal-glow": 0.3 + 0.7 * phase(art, 12, 88),
    "--seal": 1 - phase(art, 0, 29),
    "--orbit": phase(art, 0, 56),
    "--wave": phase(art, 8, 31) * (1 - phase(art, 45, 80)),
    "--radius": open * 157 - 44 + "%",
    "--focus": 1 - phase(art, 18, 74),
    "--category": fade(categoryStart, 20),
    "--rarity": fade(rarityStart, 62),
    "--clue": fade(seriesStart, 40),
    "--identity": fade(nameStart, 99)
  } as CSSProperties;
}

function MysteryVeil() {
  return (
    <div className={s.veil} aria-hidden="true">
      <div className={s.sky} />
      <div className={s.seal}>
        <div className={s.orbit} />
        <div className={s.sigil} />
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}

// Only the historical gallery uses the Master effects from 2088b543.
function Sample({
  card,
  fallback,
  master = false,
  masterFrame = false,
  inCollection = false,
  signature = false,
  infinity = false,
  progress = 100,
  unknown
}: {
  card: Card;
  fallback: string;
  master?: boolean;
  masterFrame?: boolean;
  inCollection?: boolean;
  signature?: boolean;
  infinity?: boolean;
  progress?: number;
  unknown?: string;
}) {
  const [unavailable, setUnavailable] = useState("");
  const showCategory = progress > categoryStart;
  const showRarity = progress > rarityStart;
  const showName = progress > nameStart;
  const showSeries = progress > seriesStart;
  const refined = !master;
  const franchise = formatLicenseName(card.anime);
  const suffix = master ? " (Master)" : "";
  const evolved = master || infinity;
  const joined = refined && infinity;
  const question = (
    <span className={s.mysteryBadge} aria-hidden="true">
      <span>
        {refined ? (
          <svg
            className={s.questionMark}
            viewBox="0 0 16 24"
            fill="currentColor"
          >
            <path d="M.6 7.1C.8 2.8 3.8.4 8.3.4c4.4 0 7.1 2.3 7.1 6 0 3.1-1.6 4.5-3.8 6.1-1.7 1.2-2 1.9-2 3.8H5.4c0-3.4.4-4.8 3.1-6.8 1.5-1.1 2.2-1.8 2.2-3 0-1.5-.9-2.3-2.6-2.3-1.8 0-2.8 1.1-3 3.2Z" />
            <path d="m7.5 17.6 3.1 3.1-3.1 3.1-3.1-3.1Z" />
          </svg>
        ) : (
          "?"
        )}
      </span>
    </span>
  );
  return (
    <div
      className={s.sample}
      data-finish="diamond"
      data-refined={refined || undefined}
      style={
        progress < 100
          ? revealStyle(progress, inCollection, signature)
          : undefined
      }
      data-signature={signature || undefined}
      data-veiled={progress < 100 || undefined}
    >
      <div
        data-m13-style={master ? "solstice" : undefined}
        data-m13-prestige={master || undefined}
        data-master-frame={masterFrame ? "" : undefined}
        className={`yk-card yk-rarity-${card.rarity}${master ? " yk-animated" : ""}${evolved ? " yk-evolved" : ""}`}
      >
        <div
          className="yk-card-clip"
          role="img"
          aria-label={[
            showName ? card.name + suffix : unknown,
            showCategory && card.category,
            showRarity && card.rarity + (evolved ? " Infinity" : ""),
            showSeries && franchise
          ]
            .filter(Boolean)
            .join(" · ")}
        >
          <div className="yk-card-frame" />
          <div className="yk-card-interior">
            {(master || (!masterFrame && card.rarity === "LR")) && (
              <div className="yk-card-line" />
            )}
            <div className="yk-card-art">
              {unavailable === card.image ? (
                <span className="yk-card-missing">{fallback}</span>
              ) : (
                <Image
                  unoptimized
                  loading="eager"
                  src={card.image}
                  width={300}
                  height={420}
                  alt=""
                  onError={() => setUnavailable(card.image)}
                />
              )}
            </div>
            {master && <div className="yk-card-foil" />}
            {progress < 100 && <MysteryVeil />}
            {signature && <Signature progress={progress} infinity={infinity} />}
            <div className="yk-card-content">
              <div className="yk-card-top">
                {showCategory && (
                  <span className="yk-card-category" title={card.category}>
                    {card.category}
                  </span>
                )}
                {showRarity && (
                  <span className="yk-card-badges">
                    <span className="yk-card-badge">{card.rarity}</span>
                    {evolved && (
                      <span
                        className={`yk-shiny-badge yk-evolved-badge${joined ? " " + s.joined : ""}`}
                        title={card.rarity + " Infinity"}
                      >
                        <InfinitySymbol className="yk-evolved-symbol" />
                        {joined && question}
                      </span>
                    )}
                    {!joined && question}
                  </span>
                )}
              </div>
              <div className="yk-card-bottom">
                <span
                  className="yk-card-name"
                  data-long={showName && card.name.length > 7 ? "" : undefined}
                  title={showName ? card.name + suffix : undefined}
                >
                  <span>{showName ? card.name : " "}</span>
                  {suffix}
                </span>
                <span
                  className="yk-card-anime"
                  title={showSeries ? franchise : undefined}
                >
                  {showSeries ? franchise : " "}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function Caption({
  palette,
  label,
  rarity
}: {
  palette: Palette;
  label: string;
  rarity?: string;
}) {
  return (
    <span>
      {!rarity && (
        <Image
          unoptimized
          src={palette.icon.replace("sources/public/", "/")}
          width={26}
          height={26}
          alt=""
        />
      )}
      <small>{rarity ?? palette.number}</small>
      {label}
    </span>
  );
}

const RevealContext = createContext<{
  revealed: ReadonlySet<string>;
  remember: (id: string) => void;
} | null>(null);

// Keep discoveries above the filtered/paginated grid, scoped to this visit.
export function CollectionVisit({ children }: { children: ReactNode }) {
  const [revealed, setRevealed] = useState(() => new Set<string>());
  const [visit, setVisit] = useState(0);
  const remember = useCallback((id: string) => {
    setRevealed(previous =>
      previous.has(id) ? previous : new Set(previous).add(id)
    );
  }, []);

  useEffect(() => {
    // The browser can restore an entire page without remounting React.
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setRevealed(new Set());
      setVisit(value => value + 1);
    };
    window.addEventListener("pageshow", restore);
    return () => window.removeEventListener("pageshow", restore);
  }, []);

  return (
    <RevealContext.Provider key={visit} value={{ revealed, remember }}>
      {children}
    </RevealContext.Provider>
  );
}

// A brief pass of the mouse is reversible until the reveal finishes.
function CollectionSlot({
  cardId,
  replay = 0,
  signature = false,
  card,
  palette,
  infinity,
  masterFrame,
  position,
  labels: t,
  onOpen,
  paused
}: {
  cardId: string;
  replay?: number;
  signature?: boolean;
  card: Card;
  palette: Palette;
  infinity: boolean;
  masterFrame: boolean;
  position: number;
  labels: Labels;
  onOpen: () => void;
  paused: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const { revealed, remember } = useContext(RevealContext)!;
  const discovered = revealed.has(cardId);
  const touch = useRef(false);
  const [progress, setProgress] = useState(discovered ? 100 : 0);
  const last = useRef(progress);
  const lastReplay = useRef(replay);
  const active = hovered || focused || discovered;

  useEffect(() => {
    if (replay && replay !== lastReplay.current) {
      lastReplay.current = replay;
      last.current = 0;
      // Pin the reveal just like a tap, even if the pointer moves away.
      if (!discovered) {
        remember(cardId);
        return;
      }
    }
    const target = active ? 100 : 0;
    const from = last.current;
    if (target === from) return;
    const instant =
      paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const travel = ((active ? 1650 : 1400) * Math.abs(target - from)) / 100;
    const start = performance.now();
    let frame: number;
    function tick(now: number) {
      const fraction = instant
        ? 1
        : Math.max(0, Math.min(1, (now - start) / travel));
      last.current =
        fraction === 1 ? target : from + (target - from) * fraction;
      setProgress(last.current);
      if (fraction < 1) frame = requestAnimationFrame(tick);
      else if (active) remember(cardId);
    }
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [active, paused, cardId, remember, replay, discovered]);

  return (
    <button
      type="button"
      className={s.open}
      aria-haspopup="dialog"
      aria-label={[
        t.zoom,
        progress > nameStart ? card.name : t.unknown,
        position + 1
      ].join(" · ")}
      data-palette={palette.id}
      data-demo-card={signature ? cardId : undefined}
      style={
        {
          ...metal(palette),
          "--twinkle-delay": -position * 0.37 + "s"
        } as CSSProperties
      }
      onPointerEnter={event => {
        setHovered(event.pointerType !== "touch");
      }}
      onPointerDown={event => {
        touch.current = event.pointerType === "touch";
        if (touch.current) setFocused(false);
      }}
      onPointerLeave={() => setHovered(false)}
      onPointerCancel={() => {
        touch.current = false;
        setHovered(false);
      }}
      onFocus={event =>
        setFocused(
          !touch.current && event.currentTarget.matches(":focus-visible")
        )
      }
      onBlur={() => {
        touch.current = false;
        setFocused(false);
      }}
      onClick={event => {
        // Native clicks exclude scrolling. Keyboard activation still opens directly.
        const fromTouch = touch.current && event.detail > 0;
        touch.current = false;
        remember(cardId);
        if (fromTouch && !discovered) return;
        onOpen();
      }}
    >
      <Sample
        inCollection
        signature={signature}
        card={card}
        infinity={infinity}
        masterFrame={masterFrame}
        progress={progress}
        unknown={t.unknown}
        fallback={t.noArt}
      />
    </button>
  );
}

export function LocalMysteryCard({
  cardId,
  replay,
  signature,
  card,
  labels,
  position,
  onOpen
}: {
  cardId: string;
  replay: number;
  signature: boolean;
  card: Card & { isEvolved?: boolean };
  labels: Labels;
  position: number;
  onOpen?: () => void;
}) {
  const palette = palettes.find(
    p => p.id === (card.rarity === "LR" ? "gold" : "lotus")
  )!;
  return (
    <div className={`${s.page} ${s.embedded}`} data-mystery="true">
      {onOpen ? (
        <CollectionSlot
          cardId={cardId}
          replay={replay}
          signature={signature}
          card={card}
          palette={palette}
          infinity={!!card.isEvolved}
          masterFrame={false}
          position={position}
          labels={labels}
          paused={false}
          onOpen={onOpen}
        />
      ) : (
        <div data-palette={palette.id} style={metal(palette)}>
          <Sample
            card={card}
            signature={signature}
            infinity={card.isEvolved}
            fallback={labels.noArt}
          />
        </div>
      )}
    </div>
  );
}

export function MasterPalettes({
  labels: t,
  cards,
  initialCollection = false,
  locale
}: {
  labels: Labels;
  cards?: Card[];
  initialCollection?: boolean;
  locale: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const slot = useRef<HTMLDivElement>(null);
  const gallery = useRef<HTMLElement>(null);
  const [paused, setPaused] = useState(false);
  const [infinity, setInfinity] = useState(false);
  const [masterFrame, setMasterFrame] = useState(false);
  const [collection, setCollection] = useState(initialCollection);
  const [pair, setPair] = useState(0);
  const controls = useReveal();
  const revealing = !!cards && !collection;
  const progress = revealing ? controls.progress : 100;
  const showRarity = progress > rarityStart;
  const [art, setArt] = useState(-1);
  const [index, setIndex] = useState(0);
  const [choice, choose] = useState(-1);
  const name = (i: number) => t.names[tiers[i]];
  const groups = [
    { rarity: "SSR", id: "lotus", label: t.names.tier10 },
    { rarity: "LR", id: "gold", label: t.names.tier3 }
  ].map(({ rarity, id, label }) => ({
    rarity,
    label: masterFrame ? label : t.standardFrame,
    palette: palettes.find(p => p.id === id)!,
    samples: cards?.filter(c => c.rarity === rarity) ?? []
  }));
  const previews = (cards ?? []).map(card => ({
    ...groups.find(group => group.rarity === card.rarity)!,
    card
  }));
  // Offset the LR examples so each pair has two different series.
  const visible = revealing
    ? groups.map(({ samples }, i) => samples[(pair + 2 * i) % samples.length])
    : [];
  const current = previews[index];
  const active = current?.palette ?? palettes[index];
  const count = cards ? previews.length : palettes.length;
  useEffect(() => {
    if (cards) return;
    const observer = new ResizeObserver(([entry]) =>
      gallery.current?.style.setProperty(
        "--slot-width",
        entry.contentRect.width + "px"
      )
    );
    observer.observe(slot.current!);
    const frame = requestAnimationFrame(() => {
      try {
        const id = localStorage.getItem(storageKey);
        choose(palettes.findIndex(p => p.id === id));
      } catch {
        /* Session-only selection. */
      }
    });
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [cards]);
  function toggleChoice() {
    const next = choice === index ? -1 : index;
    choose(next);
    try {
      if (next === -1) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, active.id);
    } catch {
      /* Storage is optional for the preview. */
    }
  }
  function open(i: number) {
    setIndex(i);
    dialog.current?.showModal();
  }
  function move(step: number) {
    if (revealing) {
      const other = visible.find(card => card !== current.card);
      setIndex(previews.findIndex(p => p.card === other));
    } else setIndex(i => (i + step + count) % count);
  }
  const player = revealing && <RevealControls controls={controls} labels={t} />;
  const comparison = cards && (
    <div className={s.compare} role="group" aria-label={t.compare}>
      <button
        type="button"
        aria-pressed={revealing}
        onClick={() => setCollection(false)}
      >
        {t.reveal}
      </button>
      <button
        type="button"
        aria-pressed={collection}
        onClick={() => {
          controls.seek(controls.progress);
          setCollection(true);
        }}
      >
        {t.collection}
      </button>
    </div>
  );
  const pauseButton = (
    <button
      className={s.pause}
      type="button"
      aria-pressed={paused}
      aria-label={paused ? t.resume : t.pause}
      title={paused ? t.resume : t.pause}
      onClick={() => setPaused(p => !p)}
    >
      <svg
        viewBox="0 0 16 16"
        width="14"
        height="14"
        fill="currentColor"
        aria-hidden="true"
      >
        <path d={paused ? "M3 1l11 7-11 7z" : "M3 2h3v12H3zm7 0h3v12h-3z"} />
      </svg>
      <span>{paused ? t.resume : t.pause}</span>
    </button>
  );
  return (
    <main
      className={s.page}
      data-paused={paused}
      data-mystery={!!cards}
      data-stage={revealing || undefined}
    >
      <header className={s.header}>
        <div>
          <p>{t.intro}</p>
          <h1>{cards ? t.mystery : t.title}</h1>
        </div>
        <div className={s.tools}>
          {comparison}
          {cards && (
            <select
              aria-label={t.frame}
              value={masterFrame ? "master" : "standard"}
              onChange={event =>
                setMasterFrame(event.target.value === "master")
              }
            >
              <option value="standard">{t.standardFrame}</option>
              <option value="master">{t.masterFrame}</option>
            </select>
          )}
          {!cards && (
            <a className={s.switchView} href={`?lang=${locale}`}>
              {t.mystery}
            </a>
          )}
          {cards ? (
            showRarity && (
              <select
                aria-label={t.version}
                value={infinity ? "infinity" : "regular"}
                onChange={event =>
                  setInfinity(event.target.value === "infinity")
                }
              >
                <option value="regular">{t.regular}</option>
                <option value="infinity">∞ Infinity</option>
              </select>
            )
          ) : (
            <select
              aria-label={t.art}
              value={art}
              onChange={event => setArt(Number(event.target.value))}
            >
              <option value={-1}>{t.mixed}</option>
              {palettes.map((p, i) => (
                <option key={p.id} value={i}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          {!revealing && pauseButton}
        </div>
      </header>
      {cards ? (
        <>
          {collection ? (
            <CollectionVisit>
              <section className={s.collectionGrid} aria-label={t.collection}>
                <p className={s.hoverHint}>{t.hoverHint}</p>
                <p className={s.tapHint}>{t.tapHint}</p>
                {previews.map(({ card, palette }, i) => (
                  <CollectionSlot
                    key={card.image}
                    cardId={card.image}
                    card={card}
                    palette={palette}
                    labels={t}
                    infinity={infinity}
                    masterFrame={masterFrame}
                    position={i}
                    paused={paused}
                    onOpen={() => open(i)}
                  />
                ))}
              </section>
            </CollectionVisit>
          ) : (
            <div className={s.pair}>
              {groups.map(({ rarity, label, palette, samples }) => (
                <section
                  key={rarity}
                  style={metal(palette)}
                  data-palette={palette.id}
                >
                  {showRarity ? (
                    <h2 style={{ opacity: phase(progress, rarityStart, 62) }}>
                      <Caption
                        palette={palette}
                        label={label}
                        rarity={rarity}
                      />
                    </h2>
                  ) : (
                    <div aria-hidden="true" className={s.hiddenCaption} />
                  )}
                  {samples
                    .filter(card => visible.includes(card))
                    .map((card, i) => (
                      <button
                        key={card.image}
                        style={
                          {
                            "--twinkle-delay": `${-i - (rarity === "LR" ? 0.5 : 0)}s`
                          } as CSSProperties
                        }
                        type="button"
                        className={s.open}
                        aria-haspopup="dialog"
                        aria-label={[
                          t.zoom,
                          progress > nameStart ? card.name : t.unknown,
                          progress > categoryStart && card.category,
                          progress > seriesStart &&
                            formatLicenseName(card.anime),
                          showRarity &&
                            (infinity ? rarity + " Infinity" : rarity),
                          showRarity && label
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                        onClick={() =>
                          open(previews.findIndex(p => p.card === card))
                        }
                      >
                        <Sample
                          card={card}
                          infinity={infinity}
                          masterFrame={masterFrame}
                          progress={progress}
                          unknown={t.unknown}
                          fallback={t.noArt}
                        />
                      </button>
                    ))}
                </section>
              ))}
            </div>
          )}
          {player}
          <div className={s.extra}>
            {revealing && (
              <button
                type="button"
                className={s.switchView}
                onClick={() => {
                  controls.seek(0);
                  setPair(i => (i + 1) % groups[0].samples.length);
                }}
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M3 6h2c5 0 8 12 13 12h3m-3-3 3 3-3 3M3 18h2c2 0 3-1.6 4-3m6-7c1-1 2-2 3-2h3m-3-3 3 3-3 3" />
                </svg>
                {t.change}
              </button>
            )}
            <a className={s.switchView} href={`?lang=${locale}&view=all`}>
              {t.all} ↗
            </a>
          </div>
        </>
      ) : (
        <>
          {choice >= 0 && (
            <button
              className={s.selected}
              style={metal(palettes[choice])}
              onClick={() => open(choice)}
            >
              {t.picked} ·{" "}
              <Caption palette={palettes[choice]} label={name(choice)} />
            </button>
          )}
          <div className={s.measure} aria-hidden="true">
            <div className={s.layout}>
              <div />
              <div className={s.binder}>
                <div className={s.slots}>
                  <div ref={slot} />
                </div>
              </div>
            </div>
          </div>
          <section ref={gallery} className={s.palettes} aria-label={t.pro}>
            {palettes.map((p, i) => (
              <button
                type="button"
                key={p.id}
                className={s.open}
                data-palette={p.id}
                style={metal(p)}
                aria-haspopup="dialog"
                aria-label={[
                  t.zoom,
                  p.number,
                  name(i),
                  (palettes[art] ?? p).name
                ].join(" · ")}
                onClick={() => open(i)}
              >
                <Sample master card={palettes[art] ?? p} fallback={t.noArt} />
                <Caption palette={p} label={name(i)} />
              </button>
            ))}
          </section>
        </>
      )}
      <dialog
        className={s.zoom}
        ref={dialog}
        data-palette={active.id}
        style={metal(active)}
        aria-label={t.zoom}
        onClick={e => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
        onKeyDown={e => {
          if (e.target instanceof HTMLInputElement) return;
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            move(e.key === "ArrowLeft" ? -1 : 1);
          }
        }}
      >
        <button
          className={s.close}
          type="button"
          aria-label={t.close}
          onClick={() => dialog.current?.close()}
        >
          ×
        </button>
        <Sample
          master={!cards}
          progress={progress}
          unknown={t.unknown}
          infinity={infinity}
          masterFrame={masterFrame}
          card={current?.card ?? palettes[art] ?? active}
          fallback={t.noArt}
        />
        <div className={s.nav}>
          <button aria-label={t.prev} onClick={() => move(-1)}>
            ‹
          </button>
          <div aria-live="polite">
            {showRarity ? (
              <Caption
                palette={active}
                label={current?.label ?? name(index)}
                rarity={current?.rarity}
              />
            ) : (
              t.unknown
            )}
          </div>
          <button aria-label={t.next} onClick={() => move(1)}>
            ›
          </button>
        </div>
        {player || (
          <div className={s.actions}>
            {pauseButton}
            {!cards && (
              <button
                className={s.pick}
                aria-pressed={index === choice}
                onClick={toggleChoice}
              >
                {index === choice ? t.clear : t.pick}
              </button>
            )}
          </div>
        )}
      </dialog>
    </main>
  );
}
