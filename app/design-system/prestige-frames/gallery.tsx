"use client";
import Image from "next/image";
import { ranks } from "@/lib/ui/pro-loyalty";
import { paletteCards } from "./palette-cards";
import { useEffect, useRef, useState } from "react";
import { YokaiCard } from "@/components/yokai-card";
import { PrestigeEmblem } from "@/components/prestige-emblem";
import s from "./frames.module.css";

const prestigeLights = ["previous", "thread", "spark", "ribbon"] as const;
type PrestigeLight = (typeof prestigeLights)[number];

type Labels = {
  prestige: string;
  cuts: string;
  artwork: string;
  pro: string;
  mixed: string;
  comparePair: string;
  palette: string;
  allPro: string;
  tierNames: Record<Palette, string>;
  title: string;
  favorites: string;
  glints: string;
  frame: string;
  light: string;
  classic: string;
  all: string;
  pause: string;
  resume: string;
  both: string;
  close: string;
  zoom: string;
  current: string;
  originals: string;
} & Record<
  PrestigeLight | Cut | Finish | GlintName | `${GlintName}Hint`,
  string
>;
const characters = [
  {
    name: "Luffy",
    anime: "One Piece",
    image: "/assets/landing/luffy.webp",
    rarity: "LR"
  },
  {
    name: "Levi",
    anime: "Attack on Titan",
    image: "/assets/landing/levi.webp",
    rarity: "SSR"
  },
  {
    name: "Satoru Gojo",
    anime: "Jujutsu Kaisen",
    image: "/assets/landing/gojou.webp",
    rarity: "SR"
  }
] as const;
const finishes = [
  "diamond",
  "gold",
  "obsidian",
  "aurora",
  "ruby",
  "jade"
] as const;
type Finish = (typeof finishes)[number];
const glints = ["star", "comet", "duet", "prism", "wave", "relay"] as const;
const favorites = ["comet", "wave", "hybrid"] as const;
const allGlints = [...glints, "hybrid"] as const;
type GlintName = (typeof allGlints)[number];
type Glint = GlintName | "classic";

function References({ label }: { label: string }) {
  const [visible, setVisible] = useState(false);
  const cards = [
    { ...characters[0], edition: "LR" },
    { ...characters[0], edition: "Infinity", isEvolved: true },
    { ...characters[0], edition: "Shiny", shiny: true },
    {
      name: "Sukuna",
      anime: "Jujutsu Kaisen",
      edition: "Blackout",
      image: "/assets/events/blackout/cards/ryomen-sukuna.webp"
    },
    {
      name: "Lucia",
      category: "Video Games",
      anime: "GTA VI",
      edition: "Sunset",
      image: "/assets/events/gta-sunset/lucia.png"
    },
    {
      name: "Makima",
      anime: "Chainsaw Man",
      edition: "Christmas",
      image: "/assets/events/christmas/cards/makima.webp"
    }
  ] as const;
  return (
    <details
      className={s.references}
      onToggle={event => setVisible(event.currentTarget.open)}
    >
      <summary>{label}</summary>
      {visible && (
        <div>
          {cards.map(({ edition, ...card }) => (
            <figure key={edition}>
              <YokaiCard
                category="Anime/Manga"
                rarity="LR"
                {...card}
                prestige={false}
              />
              <figcaption>{edition}</figcaption>
            </figure>
          ))}
        </div>
      )}
    </details>
  );
}

function Sample({
  card,
  finish,
  glint,
  prestigeLight,
  cut
}: {
  prestigeLight?: PrestigeLight;
  cut?: Cut;
  card: (typeof characters)[number] | (typeof paletteCards)[Palette];
  finish?: Finish;
  glint: Glint;
}) {
  return (
    <div
      className={cut === "iridescent" ? s.boreal : s.sample}
      data-cut={cut}
      data-prestige-light={prestigeLight}
      data-finish={finish}
      data-glint={finish && glint !== "hybrid" ? glint : undefined}
    >
      <YokaiCard
        category="Anime/Manga"
        {...card}
        prestige
        imageLoading="eager"
        previewMasterFrame={cut !== "iridescent"}
        isEvolved={!!finish && card.rarity !== "SR"}
        masterCard={
          finish ? { cardId: card.name, frame: "solstice" } : undefined
        }
      />
    </div>
  );
}

const months = {
  monarch: 12,
  seraph: 11,
  shinobi: 9,
  emerald: 6,
  amethyst: 5,
  ruby: 8,
  gold: 3,
  diamond: 7,
  lotus: 10,
  bronze: 1,
  silver: 2,
  platinum: 4,
  azure: 0
} as const;
type Palette = keyof typeof months;
const palettes = Object.keys(months) as Palette[];
const artOptions = [...palettes.map(key => paletteCards[key]), ...characters];
const numberedCuts = [
  "original",
  "crystal",
  "dust",
  "spectrum",
  "pave",
  "cascade",
  "nocturne",
  "radiance",
  "fusion",
  "iridescent"
] as const;
type Cut = (typeof numberedCuts)[number];
// Keep the original numbers when comparing the new frame with its two sources.
const pair: Cut[] = ["fusion", "iridescent"];
const featuredCuts: Cut[] = [...pair, "dust", "spectrum"];
const cuts = [
  ...featuredCuts,
  ...numberedCuts.filter(cut => !featuredCuts.includes(cut))
];
const cutNumber = (cut: Cut) => numberedCuts.indexOf(cut) + 1;

function BinderGrid({
  label,
  single = false,
  paired = false,
  children
}: {
  label: string;
  single?: boolean;
  paired?: boolean;
  children: React.ReactNode;
}) {
  const slot = useRef<HTMLDivElement>(null);
  const gallery = useRef<HTMLElement>(null);
  useEffect(() => {
    // Let the same auto-fill grid as the binder determine the real slot width.
    const element = slot.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      gallery.current?.style.setProperty(
        "--slot-width",
        entry.contentRect.width + "px"
      );
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <>
      <div aria-hidden="true" className={s.measure}>
        <div className="yk-collection-layout">
          <div />
          <div className="yk-collection-main">
            <div className="yk-panini">
              <div className="yk-panini-slots">
                <div ref={slot} />
              </div>
            </div>
          </div>
        </div>
      </div>
      <section
        ref={gallery}
        className={s.palettes}
        data-single={single}
        data-paired={paired}
        aria-label={label}
      >
        {children}
      </section>
    </>
  );
}

function MasterPalettes({
  mixed,
  labels,
  choice,
  filter,
  enlarge
}: {
  labels: Labels;
  choice: number;
  mixed: boolean;
  filter: Palette | "";
  enlarge: (palette: Palette) => void;
}) {
  return (
    <BinderGrid label={labels.pro} single={!!filter && !mixed}>
      {palettes.map((palette, index) => {
        if (filter && !mixed && palette !== filter) return null;
        const frame = filter || palette;
        const name = labels.tierNames[frame];
        const rank = ranks[months[palette]];
        const icon =
          rank.month < 6
            ? rank.src
            : rank.src.replace("/loyalty/", "/loyalty/still/");
        return (
          <button
            key={palette}
            data-palette={frame}
            type="button"
            className={s.open}
            aria-label={[
              labels.zoom,
              name,
              labels.cuts,
              mixed ? paletteCards[palette].name : characters[choice].name
            ].join(" · ")}
            onClick={() => enlarge(palette)}
          >
            <Sample
              card={mixed ? paletteCards[palette] : characters[choice]}
              glint="hybrid"
              finish="diamond"
            />
            {(!mixed || !filter) && (
              <span>
                <Image unoptimized src={icon} width={26} height={26} alt="" />
                <small>{String(index + 1).padStart(2, "0")}</small>
                {name}
              </span>
            )}
          </button>
        );
      })}
    </BinderGrid>
  );
}

function PaletteSelect({
  labels,
  value,
  change,
  allowAll = false
}: {
  labels: Labels;
  value: Palette | "";
  change: (value: Palette | "") => void;
  allowAll?: boolean;
}) {
  return (
    <select
      aria-label={labels.palette}
      value={value}
      onChange={event => change(event.target.value as Palette | "")}
    >
      {allowAll && <option value="">{labels.allPro}</option>}
      {palettes.map(palette => (
        <option value={palette} key={palette}>
          {labels.tierNames[palette]}
        </option>
      ))}
    </select>
  );
}

export function FrameGallery({
  labels,
  initialView
}: {
  labels: Labels;
  initialView: "prestige" | "cuts";
}) {
  const [prestigeLight, setPrestigeLight] = useState<PrestigeLight>("ribbon");
  const [mixed, setMixed] = useState(true);
  const [choice, choose] = useState(0);
  const [view, setView] = useState<
    "prestige" | "cuts" | "pro" | "favorites" | "glints" | "all" | "both"
  >(initialView);
  const [cutIndex, setCutIndex] = useState(0);
  const [artIndex, setArtIndex] = useState<number | "mixed" | "pair">("pair");
  const paired = artIndex === "pair";
  const previews =
    typeof artIndex === "number"
      ? cuts.map(cut => ({
          variants: [cut],
          card: artOptions[artIndex],
          key: cut
        }))
      : palettes.map(key => ({
          variants: paired ? pair : ["fusion" as const],
          card: paletteCards[key],
          key
        }));
  function cutSample(cut: Cut, card: (typeof previews)[number]["card"]) {
    return <Sample cut={cut} card={card} glint="hybrid" finish="diamond" />;
  }
  const zoomPreview = previews[cutIndex];
  const [palette, setPalette] = useState<Palette | "">("diamond");
  const [zoomArtwork, setZoomArtwork] = useState<Palette>(palettes[0]);
  const [zoomPalette, setZoomPalette] = useState<Palette>(palettes[0]);
  const [paused, setPaused] = useState(false);
  const [finish, setFinish] = useState<Finish>("diamond");
  const [glint, setGlint] = useState<Glint>("hybrid");
  const [zoomPrestige, setZoomPrestige] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const compareLights = view === "glints" || view === "favorites";
  const lights = view === "favorites" ? favorites : glints;
  const options =
    view === "prestige" ? prestigeLights : compareLights ? lights : finishes;
  const selected =
    view === "prestige" ? prestigeLight : compareLights ? glint : finish;
  const codes =
    view === "prestige"
      ? "0123"
      : compareLights
        ? lights.map(light => allGlints.indexOf(light) + 1)
        : "ABCDEF";

  function select(i: number) {
    if (view === "prestige") setPrestigeLight(prestigeLights[i]);
    else if (compareLights) setGlint(lights[i]);
    else setFinish(finishes[i]);
  }

  function name(i: number) {
    return codes[i] + " · " + labels[options[i]];
  }

  function picker() {
    return (
      <div className={s.tabs}>
        {options.map((option, i) => (
          <button
            type="button"
            key={option}
            title={labels[option]}
            aria-label={name(i)}
            aria-pressed={option === selected}
            onClick={() => select(i)}
          >
            {codes[i]}
          </button>
        ))}
      </div>
    );
  }

  function tile(i: number, prestige = false) {
    const rim = prestige ? undefined : compareLights ? finish : finishes[i];
    const light = compareLights ? lights[i] : glint;
    const label = prestige ? "Prestige" : name(i);
    return (
      <button
        key={prestige ? "prestige" : options[i]}
        type="button"
        className={s.open}
        data-finish={rim}
        aria-label={[labels.zoom, label, characters[choice].name].join(" · ")}
        onClick={() => {
          if (!prestige) select(i);
          setZoomPrestige(prestige);
          dialog.current?.showModal();
        }}
      >
        <Sample card={characters[choice]} finish={rim} glint={light} />
        <span>
          {prestige ? <PrestigeEmblem stage={1} /> : <b>{codes[i]}</b>}
          {prestige ? "Prestige" : labels[options[i]]}
        </span>
        {compareLights ? (
          <small>{labels[`${lights[i]}Hint`]}</small>
        ) : (
          i === 0 && !prestige && <small>{labels.current}</small>
        )}
      </button>
    );
  }

  return (
    <main className={s.page} data-paused={paused}>
      <div className={s.content}>
        <header className={s.header}>
          <h1>{labels.title}</h1>
          {view === "cuts" ? (
            <label className={s.setting}>
              {labels.artwork}
              <select
                value={artIndex}
                onChange={e => {
                  setCutIndex(0);
                  setArtIndex(
                    e.target.value === "mixed" || e.target.value === "pair"
                      ? e.target.value
                      : Number(e.target.value)
                  );
                }}
              >
                <option value="pair">{labels.comparePair}</option>
                <option value="mixed">
                  {labels.mixed} · 09 {labels.fusion}
                </option>
                {artOptions.map((card, i) => (
                  <option key={card.name} value={i}>
                    {card.name} · {card.rarity}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <div className={s.controls}>
              {view === "pro" && (
                <button
                  type="button"
                  aria-pressed={mixed}
                  onClick={() => setMixed(true)}
                >
                  {labels.mixed}
                </button>
              )}
              {characters.map((c, i) => (
                <button
                  type="button"
                  key={c.name}
                  aria-pressed={(view !== "pro" || !mixed) && choice === i}
                  onClick={() => {
                    choose(i);
                    if (view === "pro") setMixed(false);
                  }}
                >
                  {c.name}
                  <small data-rarity={c.rarity}>{c.rarity}</small>
                </button>
              ))}
            </div>
          )}
        </header>
        <div className={s.tools}>
          <div className={s.tabs}>
            {(
              [
                "prestige",
                "cuts",
                "pro",
                "both",
                "all",
                "favorites",
                "glints"
              ] as const
            ).map(mode => (
              <button
                key={mode}
                type="button"
                aria-pressed={view === mode}
                onClick={() => {
                  setView(mode);
                }}
              >
                {labels[mode]}
              </button>
            ))}
          </div>
          {view === "both" && picker()}
          {view === "cuts" || view === "prestige" ? null : view === "pro" ? (
            <div className={s.setting}>
              <PaletteSelect
                labels={labels}
                value={palette}
                change={setPalette}
                allowAll
              />
            </div>
          ) : (
            <label className={s.setting}>
              {compareLights ? labels.frame : labels.light}
              {compareLights ? (
                <select
                  value={finish}
                  onChange={e => setFinish(e.target.value as Finish)}
                >
                  {finishes.map((f, i) => (
                    <option value={f} key={f}>
                      {"ABCDEF"[i]} · {labels[f]}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  value={glint}
                  onChange={e => setGlint(e.target.value as Glint)}
                >
                  <option value="classic">{labels.classic}</option>
                  {allGlints.map((g, i) => (
                    <option value={g} key={g}>
                      {i + 1} · {labels[g]}
                    </option>
                  ))}
                </select>
              )}
            </label>
          )}
          <button
            className={s.pause}
            type="button"
            onClick={() => setPaused(!paused)}
          >
            <span aria-hidden="true">{paused ? "▶" : "Ⅱ"}</span>
            {paused ? labels.resume : labels.pause}
          </button>
        </div>
        <References label={labels.originals} />
        {view === "prestige" ? (
          <BinderGrid label={labels.prestige} paired>
            {prestigeLights.map((light, i) => (
              <button
                type="button"
                className={s.open}
                key={light}
                aria-label={[
                  labels.zoom,
                  labels[light],
                  characters[choice].name
                ].join(" · ")}
                onClick={() => {
                  setPrestigeLight(light);
                  dialog.current?.showModal();
                }}
              >
                <Sample
                  card={characters[choice]}
                  glint="classic"
                  prestigeLight={light}
                />
                <span>
                  <small>{i}</small>
                  {labels[light]}
                </span>
              </button>
            ))}
          </BinderGrid>
        ) : view === "cuts" ? (
          <BinderGrid
            label={paired ? labels.comparePair : labels.cuts}
            paired={paired}
          >
            {previews.map((preview, i) =>
              preview.variants.map(cut => (
                <button
                  key={preview.key + "-" + cut}
                  type="button"
                  className={s.open}
                  data-palette="diamond"
                  aria-label={[
                    labels.zoom,
                    labels[cut],
                    preview.card.name
                  ].join(" · ")}
                  onClick={() => {
                    setCutIndex(i);
                    dialog.current?.showModal();
                  }}
                >
                  {cutSample(cut, preview.card)}
                  {artIndex !== "mixed" && (
                    <span>
                      <small>{String(cutNumber(cut)).padStart(2, "0")}</small>
                      {labels[cut]}
                    </span>
                  )}
                </button>
              ))
            )}
          </BinderGrid>
        ) : view === "pro" ? (
          <MasterPalettes
            mixed={mixed}
            labels={labels}
            choice={choice}
            filter={palette}
            enlarge={selected => {
              setZoomArtwork(selected);
              setZoomPalette(palette || selected);
              dialog.current?.showModal();
            }}
          />
        ) : (
          <section
            className={s.gallery}
            data-pair={view === "both"}
            data-favorites={view === "favorites"}
            aria-label={labels[view]}
          >
            {view === "both"
              ? [
                  tile(finishes.indexOf(finish), true),
                  tile(finishes.indexOf(finish))
                ]
              : options.map((_, i) => tile(i))}
          </section>
        )}
      </div>
      <dialog
        ref={dialog}
        className={s.zoom}
        data-paired={view === "cuts" && paired}
        data-palette={
          view === "cuts" ? "diamond" : view === "pro" ? zoomPalette : undefined
        }
        aria-label={labels.zoom}
        onKeyDown={e => {
          if (
            !["ArrowLeft", "ArrowRight"].includes(e.key) ||
            e.target instanceof HTMLSelectElement
          )
            return;
          if (view === "cuts") {
            e.preventDefault();
            setCutIndex(
              (cutIndex + (e.key === "ArrowLeft" ? -1 : 1) + previews.length) %
                previews.length
            );
            return;
          }
          if (view === "pro") {
            e.preventDefault();
            const step = e.key === "ArrowLeft" ? -1 : 1;
            const current = mixed ? zoomArtwork : zoomPalette;
            const next =
              palettes[
                (palettes.indexOf(current) + step + palettes.length) %
                  palettes.length
              ];
            if (mixed) setZoomArtwork(next);
            if (!mixed || !palette) setZoomPalette(next);
            return;
          }
          if (view !== "prestige" && zoomPrestige) return;
          e.preventDefault();
          const i = options.findIndex(o => o === selected);
          select(
            (i + (e.key === "ArrowLeft" ? -1 : 1) + options.length) %
              options.length
          );
        }}
        onClick={e => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        <button
          type="button"
          className={s.close}
          aria-label={labels.close}
          onClick={() => dialog.current?.close()}
        >
          ×
        </button>
        {view === "prestige" ? (
          <>
            <Sample
              card={characters[choice]}
              glint="classic"
              prestigeLight={prestigeLight}
            />
            <strong aria-live="polite">{labels[prestigeLight]}</strong>
            {picker()}
          </>
        ) : view === "cuts" ? (
          <>
            <div className={paired ? s.zoomPair : undefined} aria-live="polite">
              {zoomPreview.variants.map(cut => (
                <div key={cut}>
                  {cutSample(cut, zoomPreview.card)}
                  <strong>
                    {paired && String(cutNumber(cut)).padStart(2, "0") + " · "}
                    {labels[cut]}
                  </strong>
                </div>
              ))}
            </div>
            {typeof artIndex !== "number" ? (
              <div className={s.zoomPicker}>
                <select
                  aria-label={labels.artwork}
                  value={cutIndex}
                  onChange={e => setCutIndex(Number(e.target.value))}
                >
                  {palettes.map((key, i) => (
                    <option key={key} value={i}>
                      {paletteCards[key].name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className={s.tabs}>
                {cuts.map((cut, i) => (
                  <button
                    key={cut}
                    type="button"
                    title={labels[cut]}
                    aria-label={labels[cut]}
                    aria-pressed={i === cutIndex}
                    onClick={() => setCutIndex(i)}
                  >
                    {cutNumber(cut)}
                  </button>
                ))}
              </div>
            )}
          </>
        ) : view === "pro" ? (
          <>
            <Sample
              card={mixed ? paletteCards[zoomArtwork] : characters[choice]}
              glint="hybrid"
              finish="diamond"
            />
            <div className={s.zoomPicker}>
              <PaletteSelect
                labels={labels}
                value={zoomPalette}
                change={p => {
                  if (p) setZoomPalette(p);
                }}
              />
            </div>
          </>
        ) : (
          <>
            <Sample
              card={characters[choice]}
              finish={zoomPrestige ? undefined : finish}
              glint={glint}
            />
            <strong aria-live="polite">
              {zoomPrestige
                ? "Prestige"
                : name(options.findIndex(o => o === selected))}
            </strong>
            {!zoomPrestige && picker()}
          </>
        )}
      </dialog>
    </main>
  );
}
