"use client";

import { useTranslations } from "next-intl";
import type { CollectedCard } from "@/lib/data/cards";
import Image from "next/image";
import { InfinitySymbol } from "@/components/infinity-symbol";
import {
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type CSSProperties
} from "react";
import { formatLicenseName } from "@/lib/ui/license-name";
import "@/styles/cards.css";

import s from "./frames.module.css";
import { Signature } from "./signature";
import palettes from "./palettes.json";
import { RevealContext } from "./visit";
import { YokaiCard, type YokaiCardProps } from "@/components/yokai-card";

type Labels = { zoom: string; unknown: string; noArt: string };
type Palette = (typeof palettes)[number];
type Card = Pick<
  Palette,
  "name" | "image" | "anime" | "category" | "rarity"
> & { live?: YokaiCardProps; status?: ReactNode };
export function metal({ colors }: Palette) {
  return Object.fromEntries(
    Object.entries(colors).map(([key, value]) => ["--" + key, value])
  ) as CSSProperties;
}

export const categoryStart = 12;
export const seriesStart = 32;
export const rarityStart = 54;
export const nameStart = 89;

// All layers use the same timeline so scrubbing backwards also hides clues.
export function phase(progress: number, from: number, to: number) {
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
export function Sample({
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
      aria-hidden={progress < 100 || undefined}
    >
      {progress === 100 && card.status}
      {card.live ? (
        <YokaiCard
          {...card.live}
          mysteryReveal={{
            layers: (
              <>
                {progress < 100 && <MysteryVeil />}
                <Signature progress={progress} infinity={infinity} />
              </>
            ),
            badge: question,
            joined: s.joined
          }}
        />
      ) : (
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
              {signature && (
                <Signature progress={progress} infinity={infinity} />
              )}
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
                    data-long={
                      showName && card.name.length > 7 ? "" : undefined
                    }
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
      )}
    </div>
  );
}

// A brief pass of the mouse is reversible until the reveal finishes.
export function CollectionSlot({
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
      data-demo-card={signature && !card.live ? cardId : undefined}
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

export function MysteryCard({
  cardId,
  replay,
  progress,
  signature,
  card,
  labels,
  position,
  onOpen
}: {
  cardId: string;
  replay: number;
  progress?: number;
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
            progress={progress}
            inCollection={progress !== undefined}
            signature={signature}
            infinity={card.isEvolved}
            fallback={labels.noArt}
          />
        </div>
      )}
    </div>
  );
}

export default function LiveMysteryCard({
  card,
  position = 0,
  status,
  onOpen,
  art
}: {
  card: CollectedCard;
  position?: number;
  status?: ReactNode;
  onOpen?: () => void;
  art: Partial<YokaiCardProps>;
}) {
  const t = useTranslations("collectionShared.certificate");
  return (
    <MysteryCard
      cardId={card.instanceId}
      position={position}
      signature
      replay={0}
      labels={{ zoom: t("zoom"), unknown: t("unknown"), noArt: t("noArt") }}
      card={{
        ...card,
        status,
        anime: card.anime ?? "",
        live: { ...card, ...art }
      }}
      onOpen={onOpen}
    />
  );
}
