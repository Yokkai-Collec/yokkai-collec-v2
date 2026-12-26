"use client";

import { formatLicenseName } from "@/lib/ui/license-name";
import Image from "next/image";

import { useEffect, useRef, useState, type CSSProperties } from "react";

import "@/styles/cards.css";
import "./solstice.css";
import s from "@/components/mystery-cards/frames.module.css";
import { CollectionVisit } from "@/components/mystery-cards/visit";
export { CollectionVisit };
import {
  Sample,
  phase,
  metal,
  nameStart,
  categoryStart,
  seriesStart,
  rarityStart,
  CollectionSlot
} from "@/components/mystery-cards/reveal";
export { MysteryCard as LocalMysteryCard } from "@/components/mystery-cards/reveal";
import palettes from "@/components/mystery-cards/palettes.json";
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
const stops = [0, 20, 40, 62, 100];
const duration = 8600;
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
