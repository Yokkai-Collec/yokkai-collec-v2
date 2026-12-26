"use client";

import { InfinitySymbol } from "@/components/infinity-symbol";
import { formatLicenseName } from "@/lib/ui/license-name";
import { useTranslations } from "next-intl";
import {
  CardShowcaseEffect,
  type ChristmasEffectMotion
} from "@/components/card-showcase-effect";
import { useInvocationCardBack } from "@/components/invocation-card-back";

import { cardRarityLabel } from "@/lib/ui/card-rarity-label";
import {
  invocationBackFrame,
  invocationBackImage
} from "@/lib/ui/booster-opening-document";
import type { FirstLrCopySource } from "@/lib/data/first-lr-copies";
import { lazy, Suspense, useEffect, useState } from "react";
import type { EditionOrigin } from "@/lib/data/mystery-editions";
import type { CSSProperties, ReactNode, SyntheticEvent } from "react";
import type { Rarity } from "@/lib/data/cards";
import {
  CARD_COSMETIC_DISPLAY,
  cosmeticNameId,
  normalizeCardCosmetics,
  type CardCosmeticLoadout
} from "@/lib/ui/card-cosmetics";
import "@/styles/cards.css";
import "@/styles/card-prestige.css";
import "@/styles/master/boreal.css";

const CopyEdition = lazy(() => import("@/components/mystery-edition"));
const editionId = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
export function MysteryEdition(
  props: Pick<
    YokaiCardProps,
    "instanceId" | "listingId" | "mysteryEdition" | "mysteryEditionChecked"
  > & {
    details?: boolean;
    marker?: boolean;
  }
) {
  if (
    !props.mysteryEdition &&
    (props.mysteryEditionChecked ||
      !editionId.test(props.listingId ?? props.instanceId ?? ""))
  )
    return null;
  return (
    <Suspense fallback={null}>
      <CopyEdition {...props} />
    </Suspense>
  );
}

export type YokaiCardProps = {
  prestige?: boolean;
  prestigeStage?: import("@/lib/ui/binder-prestige").BinderPrestige["stage"];
  previewMasterFrame?: boolean;
  masterCard?: import("@/lib/ui/binder-prestige").MasterCard;
  id?: string;
  rarity: Rarity;
  instanceId?: string;
  listingId?: string;
  mysteryEdition?: EditionOrigin;
  mysteryEditionChecked?: boolean;
  copyInstanceIds?: readonly string[];
  firstLrCopy?: FirstLrCopySource | null;
  hideFirstLrBadge?: boolean;
  shiny?: boolean;
  isEvolved?: boolean;
  name: string;
  image?: string;
  category: string;
  anime?: string;
  number?: string | number;
  animated?: boolean;
  christmasMotion?: ChristmasEffectMotion;
  christmasEffectDisabled?: boolean;
  className?: string;
  fallbackImage?: string;
  catalogueImage?: string;
  imageSizes?: string;
  imageLoading?: "lazy" | "eager";
  categoryAccessory?: ReactNode;
  rarityAccessory?: ReactNode;
  mysteryReveal?: { layers: ReactNode; badge: ReactNode; joined: string };
  cosmetics?: CardCosmeticLoadout;
};
// Grid size for card tiles: about 190 px on desktop, 2 columns on phones.
export const GRID_CARD_IMAGE_SIZES =
  "(max-width: 640px) 46vw, (max-width: 1024px) 30vw, 190px";
// Widths allowed by the Next image optimizer (imageSizes + deviceSizes). The
// large ones are only picked for landscape art (see fitCoverSizes).
const GRID_CARD_WIDTHS = [256, 384, 640, 1080, 1920];

// Art fills the portrait frame (object-fit: cover). Landscape art is scaled up
// to the frame height and cropped, so a variant chosen by the tile width alone
// is too small and looks blurry. Once loaded, ask for a variant as wide as the
// cover scale needs. Portrait art keeps its light variant.
export const fitCoverSizes = (img: HTMLImageElement | null) => {
  const frame = img?.parentElement;
  if (!img?.sizes || !frame || !img.naturalWidth || !img.naturalHeight) return;
  const { clientWidth: width, clientHeight: height } = frame;
  if (!width || !height) return;
  const cover = img.naturalWidth / img.naturalHeight / (width / height);
  if (cover <= 1.05) return;
  const sizes = `${Math.ceil(width * cover)}px`;
  if (img.sizes !== sizes) img.sizes = sizes;
};
// Grid tiles only (imageSizes given): catalogue art hosted on our public
// Storage gets resized WebP at quality 85, sharp at 2x density. Details keep
// the exact original, and other sources (custom art, GIFs) stay untouched.
function gridCardSrcSet(image?: string, sizes?: string) {
  const base =
    typeof process === "undefined"
      ? undefined
      : process.env.NEXT_PUBLIC_SUPABASE_URL?.replace(/\/+$/, "");
  if (!image || !sizes || !base) return undefined;
  const prefix = `${base}/storage/v1/object/public/card-images/`;
  if (!image.startsWith(prefix) || /[?#]/.test(image)) return undefined;
  const url = encodeURIComponent(image);
  return GRID_CARD_WIDTHS.map(
    width => `/_next/image?url=${url}&w=${width}&q=85 ${width}w`
  ).join(", ");
}
// Imgur serves animated GIFs as MP4 too, 10 to 20 times lighter. Same rule as
// imgurGifVideo in lib/ui/custom-image-media.ts (kept local: this component's
// tests load it with a closed import list).
const imgurGifVideo = (url?: string) => {
  const match = url
    ? /^https:\/\/i\.imgur\.com\/([A-Za-z0-9]+)\.gif$/i.exec(url)
    : null;
  return match ? `https://i.imgur.com/${match[1]}.mp4` : undefined;
};
// Custom art (Imgur, Pinterest) can weigh several MB. Until it is painted, the
// card shows its catalogue art (resized) instead of an empty frame.
const markArtReady = (media: HTMLElement | null) => {
  if (media?.parentElement) media.parentElement.dataset.artReady = "true";
};
const watchArtReady = (media: HTMLImageElement | HTMLVideoElement | null) => {
  // Loaded before hydration: the load event already fired, check the state.
  if (!media) return;
  const ready =
    media instanceof HTMLImageElement
      ? media.complete && media.naturalWidth > 0
      : media.readyState >= 2;
  if (ready) markArtReady(media);
};
// Imgur has no MP4 for this GIF: show the GIF itself.
const showGifInstead = (video: HTMLVideoElement) => {
  const gif = video.parentElement?.querySelector<HTMLImageElement>(
    "img[data-gif-fallback]"
  );
  video.remove();
  if (gif?.dataset.gifFallback) gif.src = gif.dataset.gifFallback;
};
const spots = [
  [12, 18],
  [78, 26],
  [20, 62],
  [70, 58],
  [48, 14],
  [84, 46],
  [8, 40],
  [58, 70]
];

let gridObserver: IntersectionObserver | undefined;
function observeGridCard(card: HTMLDivElement | null) {
  if (
    !card?.closest(".yk-card-grid") ||
    typeof IntersectionObserver === "undefined"
  )
    return;
  const observer = (gridObserver ??= new IntersectionObserver(
    entries => {
      for (const { target, isIntersecting } of entries) {
        target.toggleAttribute("data-offscreen", !isIntersecting);
        const video = target.querySelector("video[autoplay]");
        if (video instanceof HTMLVideoElement) {
          if (isIntersecting) void video.play().catch(() => undefined);
          else video.pause();
        }
      }
    },
    { rootMargin: "80px" }
  ));
  observer.observe(card);
  return () => observer.unobserve(card);
}

let consumedCardObserver: IntersectionObserver | undefined;
let observedConsumedCards = 0;

function observeConsumedCard(layer: HTMLDivElement | null) {
  if (!layer) return;
  if (typeof IntersectionObserver === "undefined") {
    layer.dataset.consumedVisible = "";
    return;
  }
  const observer = (consumedCardObserver ??= new IntersectionObserver(
    entries => {
      for (const { target, isIntersecting } of entries) {
        target.toggleAttribute("data-consumed-visible", isIntersecting);
      }
    }
  ));
  observedConsumedCards++;
  observer.observe(layer);
  return () => {
    observer.unobserve(layer);
    if (--observedConsumedCards === 0) {
      observer.disconnect();
      consumedCardObserver = undefined;
    }
  };
}

function ConsumedCardEffect() {
  return (
    <div
      className="yk-card-cosmetic-motion"
      data-cosmetic-animation="burned_card"
      ref={observeConsumedCard}
      aria-hidden="true"
    >
      <span className="yk-consumed-paper" />
    </div>
  );
}

const glassImpacts = [
  {
    x: 85,
    y: 22.86,
    region: "polygon(0 0, 100% 0, 100% 76%, 0 50%)",
    delay: 100,
    scale: 1,
    directions: [145, 172, 201, 230, 268, 305, 24, 58, 91, 123]
  },
  {
    x: 13.33,
    y: 78.81,
    region: "polygon(0 50%, 100% 76%, 100% 100%, 0 100%)",
    delay: 250,
    scale: 0.72,
    directions: [6, 48, 96, 142, 224, 276, 322]
  }
];

function playGlassBreak(layer: HTMLDivElement) {
  const burst = document.createElement("span");
  burst.className = "yk-glass-burst";
  layer.append(burst);
  const animations: Animation[] = [];

  for (const { x, y, region, delay, scale, directions } of glassImpacts) {
    const pane = document.createElement("span");
    pane.className = "yk-glass-pane";
    pane.style.clipPath = region;
    const cracks = document.createElement("span");
    cracks.className = "yk-glass-cracks";
    pane.append(cracks);
    burst.append(pane);
    animations.push(
      cracks.animate(
        [
          { clipPath: `circle(0% at ${x}% ${y}%)` },
          { clipPath: `circle(120% at ${x}% ${y}%)` }
        ],
        {
          delay,
          duration: 230,
          easing: "cubic-bezier(.15,.7,.25,1)",
          fill: "both"
        }
      )
    );

    const spark = document.createElement("span");
    spark.className = "yk-glass-spark";
    spark.style.left = `${x}%`;
    spark.style.top = `${y}%`;
    burst.append(spark);
    animations.push(
      spark.animate(
        [
          {
            opacity: 0,
            transform: `translate(-50%, -50%) scale(${scale * 0.5})`
          },
          { opacity: 0.82, offset: 0.17 },
          {
            opacity: 0,
            transform: `translate(-50%, -50%) scale(${scale * 1.45})`
          }
        ],
        { delay, duration: 260, fill: "both" }
      )
    );

    for (const [index, angle] of directions.entries()) {
      const shard = document.createElement("span");
      shard.className = "yk-glass-shard";
      shard.style.left = `${x}%`;
      shard.style.top = `${y}%`;
      shard.style.width = `${(2.4 + (index % 4) * 0.9) * scale}cqw`;
      burst.append(shard);

      const radians = (angle * Math.PI) / 180;
      const distance = (12 + (index % 5) * 4.7) * scale;
      const dx = Math.cos(radians) * distance;
      const dy = Math.sin(radians) * distance;
      const turn = (index % 2 === 0 ? 1 : -1) * (80 + index * 17);
      animations.push(
        shard.animate(
          [
            {
              opacity: 0,
              transform: `translate(-50%, -50%) rotate(${angle}deg) scale(.3)`
            },
            { opacity: 0.96, offset: 0.15 },
            {
              opacity: 0,
              transform: `translate(${dx.toFixed(2)}cqw, ${dy.toFixed(2)}cqw) rotate(${angle + turn}deg) scale(.5)`
            }
          ],
          {
            delay: delay + (index % 3) * 16,
            duration: 350 + (index % 4) * 70,
            easing: "cubic-bezier(.12,.58,.32,1)",
            fill: "both"
          }
        )
      );
    }
  }

  void Promise.allSettled(animations.map(animation => animation.finished)).then(
    () => {
      burst.remove();
      delete layer.dataset.glassBreaking;
    }
  );
}

let glassBreakObserver: IntersectionObserver | undefined;

function observeGlassBreak(layer: HTMLDivElement | null) {
  if (
    !layer ||
    typeof IntersectionObserver === "undefined" ||
    typeof layer.animate !== "function" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return;
  }
  const observer = (glassBreakObserver ??= new IntersectionObserver(
    entries => {
      for (const { target, intersectionRatio } of entries) {
        if (intersectionRatio < 0.2) continue;
        observer.unobserve(target);
        const pane = target as HTMLDivElement;
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
          delete pane.dataset.glassBreaking;
        } else {
          playGlassBreak(pane);
        }
      }
    },
    { threshold: 0.2 }
  ));
  layer.dataset.glassBreaking = "";
  observer.observe(layer);

  return () => {
    observer.unobserve(layer);
    layer
      .querySelector(".yk-glass-burst")
      ?.getAnimations({ subtree: true })
      .forEach(animation => animation.cancel());
    delete layer.dataset.glassBreaking;
  };
}

function CrackedGlassEffect() {
  return (
    <div
      className="yk-card-cosmetic-motion"
      data-cosmetic-animation="cracked_glass"
      ref={observeGlassBreak}
      aria-hidden="true"
    />
  );
}

function FirstLrCopyBadge({
  instanceId,
  copyInstanceIds,
  shiny,
  sunset,
  hidden,
  source: override
}: {
  instanceId?: string;
  copyInstanceIds?: readonly string[];
  shiny: boolean;
  sunset: boolean;
  hidden: boolean;
  source?: FirstLrCopySource | null;
}) {
  const t = useTranslations("collectionShared");
  const key = copyInstanceIds?.join(",") ?? instanceId ?? "";
  const [resolved, setResolved] = useState<{
    key: string;
    source?: FirstLrCopySource;
  }>({ key: "" });
  useEffect(() => {
    if (override !== undefined || !key) return;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    void import("@/lib/data/first-lr-copies")
      .then(store => {
        if (cancelled) return;
        const ids = [...new Set(key.split(","))];
        const publish = () =>
          setResolved({ key, source: store.firstLrCopySource(ids) });
        unsubscribe = store.subscribeFirstLrCopies(ids, publish);
        publish();
        store.requestFirstLrCopies(ids);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [key, override]);
  const source =
    override === undefined
      ? resolved.key === key
        ? resolved.source
        : undefined
      : override;
  if (!source) return null;
  const badgeImage = sunset
    ? "/assets/events/gta-sunset/first-copy"
    : "/images/first-copy-shiny-pearl";
  const badgeStyle = sunset
    ? " yk-first-copy-sunset"
    : shiny
      ? " yk-first-copy-shiny"
      : "";
  return (
    <span
      className={`yk-card-copy-status yk-card-first-lr${badgeStyle}`}
      style={hidden ? { visibility: "hidden" } : undefined}
      title={t("firstLrBadge")}
      role="note"
      aria-label={t(source === "legacy" ? "firstLrLegacy" : "firstLrMint")}
      data-first-lr-copy={source}
    >
      <picture className="yk-first-copy-picture">
        <source
          media="(prefers-reduced-motion: reduce)"
          srcSet={`${badgeImage}-still.png`}
        />
        <img
          src={`${badgeImage}.webp`}
          width={sunset ? 132 : 295}
          height={sunset ? 99 : 225}
          alt=""
          loading="lazy"
          decoding="async"
          draggable={false}
        />
      </picture>
    </span>
  );
}

export function isBlackoutCard({
  id,
  image,
  catalogueImage
}: Pick<YokaiCardProps, "id" | "image" | "catalogueImage">) {
  return (
    Boolean(id?.startsWith("blackout-")) ||
    /^\/assets\/events\/blackout\/cards\/[a-z0-9-]+\.(?:webp|gif)$/.test(
      catalogueImage ?? image ?? ""
    )
  );
}

export function isChristmasEditionCard({
  image,
  catalogueImage
}: Pick<YokaiCardProps, "image" | "catalogueImage">) {
  return (catalogueImage ?? image ?? "").startsWith(
    "/assets/events/christmas/cards/"
  );
}

const cardUuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

function useCardPrestige(id?: string, instance?: string, supplied?: boolean) {
  const key =
    supplied !== undefined
      ? null
      : instance && cardUuid.test(instance)
        ? "i:" + instance.toLowerCase()
        : id && cardUuid.test(id)
          ? "c:" + id.toLowerCase()
          : null;
  const [active, setActive] = useState<{
    key: string;
    frame?: import("@/lib/ui/binder-prestige").MasterFrame;
    stage?: import("@/lib/ui/binder-prestige").PrestigeStage;
  } | null>(null);
  useEffect(() => {
    if (!key) return;
    let disposed = false;
    let unsubscribe: (() => void) | undefined;
    void import("@/lib/data/card-prestige")
      .then(({ subscribeCardPrestige }) => {
        if (!disposed)
          unsubscribe = subscribeCardPrestige(key, (on, frame, stage) =>
            setActive(on ? { key, frame, stage } : null)
          );
      })
      .catch(() => {});
    return () => {
      disposed = true;
      unsubscribe?.();
    };
  }, [key]);
  return {
    prestige: supplied ?? active?.key === key,
    frame: active?.key === key ? active?.frame : undefined,
    stage: active?.key === key ? active?.stage : undefined
  };
}

// Stable across server rendering and hydration, including a card shown twice.
function masterPhase(key: string) {
  let phase = 0;
  for (const char of key) phase = (phase * 31 + char.charCodeAt(0)) % 7200;
  return { "--phase": -phase + "ms" } as CSSProperties;
}

export function YokaiCard({
  prestige: suppliedPrestige,
  prestigeStage: suppliedStage,
  previewMasterFrame = false,
  masterCard: suppliedMaster,
  id,
  rarity,
  instanceId,
  copyInstanceIds,
  firstLrCopy,
  listingId,
  mysteryEdition,
  mysteryEditionChecked,
  hideFirstLrBadge = false,
  shiny = false,
  isEvolved = false,
  name,
  image,
  category,
  anime,
  animated = true,
  christmasMotion,
  christmasEffectDisabled,
  imageLoading = "lazy",
  className = "",
  fallbackImage,
  catalogueImage,
  imageSizes,
  categoryAccessory,
  rarityAccessory,
  mysteryReveal,
  cosmetics: loadout
}: YokaiCardProps) {
  const { prestige, frame, stage } = useCardPrestige(
    id,
    instanceId,
    suppliedPrestige
  );
  const prestigeStage = suppliedStage ?? stage;
  // Binder data is keyed by character, but only eligible copies wear Diamond.
  const shinyLR = rarity === "LR" && shiny;
  const masterCard = shinyLR
    ? undefined
    : (suppliedMaster ?? (frame ? { frame } : undefined));
  const boreal =
    prestige && masterCard?.frame === "solstice" && !previewMasterFrame;
  const cosmetics = normalizeCardCosmetics(loadout);
  const blackoutPreview = id?.startsWith("blackout-") ?? false;
  const blackout = isBlackoutCard({ id, image, catalogueImage });
  const cardText = useTranslations();
  const diamondSuffix = masterCard
    ? " (" + cardText("collectionUi.prestige.masterCard") + ")"
    : "";
  const sunset = /^\/assets\/events\/gta-sunset\/(?:jason|lucia)\.png$/.test(
    catalogueImage ?? image ?? ""
  );
  const christmas = isChristmasEditionCard({ catalogueImage, image });
  // Master is cosmetic. It must not enable evolution effects or change rarity.
  const masterBadge =
    (prestigeStage === 3 || masterCard) &&
    (rarity === "C" || rarity === "R" || rarity === "SR")
      ? cardText("collectionUi.prestige.rank3")
      : undefined;
  const holo = shiny && (rarity === "SSR" || rarity === "LR");
  const evolved =
    (isEvolved || (shiny && rarity === "SSR")) &&
    (rarity === "SSR" || rarity === "LR");
  // Shiny LRs keep their original badges even with an Elite or Master frame.
  const prestigeBadges =
    masterCard ||
    (prestige &&
      !shinyLR &&
      (masterBadge ||
        (evolved &&
          (prestigeStage === 3 || (prestigeStage === 2 && rarity === "LR")))));
  const evolvedStyle = (evolved || (blackout && rarity === "LR")) && !shinyLR;
  const special = holo || evolvedStyle;
  const animationStyle = cosmetics?.animation
    ? CARD_COSMETIC_DISPLAY[cosmetics.animation]
    : undefined;
  const animationName = cosmetics?.animation
    ? cosmeticNameId(cosmetics.animation)
    : undefined;
  const finish = cosmetics?.finish
    ? CARD_COSMETIC_DISPLAY[cosmetics.finish]
    : undefined;
  const lightning = finish?.lightningColor;
  const reflection = finish?.reflectionColor;
  const showcaseScene = animationStyle?.showcaseScene;
  const hasChristmasEffect =
    rarity === "LR" &&
    (showcaseScene === "christmas" || (christmas && !christmasEffectDisabled));
  const haloColor = finish?.frameHalo
    ? (finish.haloColor ?? "spectral")
    : undefined;
  const franchise = formatLicenseName(anime?.trim());
  const sparkCount = !animated
    ? 0
    : evolvedStyle
      ? 6
      : holo
        ? 8
        : rarity === "LR"
          ? 4
          : rarity === "SSR"
            ? 3
            : 0;
  const srcSet = gridCardSrcSet(image, imageSizes);
  const customArt = Boolean(
    image && catalogueImage && image !== catalogueImage
  );
  const placeholderSizes = imageSizes ?? "300px";
  const placeholderSrcSet = customArt
    ? gridCardSrcSet(catalogueImage, placeholderSizes)
    : undefined;
  const video = customArt ? imgurGifVideo(image) : undefined;
  const artProps = {
    src: image ?? "",
    ...(srcSet ? { srcSet, sizes: imageSizes } : {}),
    width: 300,
    height: 420,
    loading: imageLoading,
    decoding: "async" as const,
    ...(placeholderSrcSet || srcSet
      ? {
          ref: (img: HTMLImageElement | null) => {
            if (placeholderSrcSet) watchArtReady(img);
            if (img?.complete) fitCoverSizes(img);
          },
          onLoad: (event: SyntheticEvent<HTMLImageElement>) => {
            if (placeholderSrcSet) markArtReady(event.currentTarget);
            fitCoverSizes(event.currentTarget);
          }
        }
      : {}),
    onError: (event: SyntheticEvent<HTMLImageElement>) => {
      // A failed resized variant first retries the exact original.
      if (event.currentTarget.srcset) {
        event.currentTarget.removeAttribute("srcset");
        event.currentTarget.removeAttribute("sizes");
        return;
      }
      const fallback = fallbackImage ?? catalogueImage;
      if (fallback && event.currentTarget.src !== fallback) {
        event.currentTarget.removeAttribute("srcset");
        event.currentTarget.src = fallback;
      }
    }
  };
  return (
    <div
      ref={observeGridCard}
      data-master-style={masterCard?.frame}
      data-master-finish={boreal ? "boreal" : undefined}
      style={
        boreal
          ? masterPhase(instanceId ?? suppliedMaster?.cardId ?? id ?? name)
          : undefined
      }
      data-prestige={prestige || undefined}
      data-master-frame={prestige && masterBadge ? "" : undefined}
      data-prestige-badges={prestigeBadges ? "" : undefined}
      data-cosmetic-filter={cosmetics?.filter}
      data-sunset={sunset || undefined}
      data-blackout={blackout || undefined}
      data-christmas={christmas || undefined}
      className={`yk-card yk-rarity-${rarity} ${evolvedStyle ? "yk-evolved" : holo ? "yk-shiny" : ""} ${animated ? "yk-animated" : ""} ${className}`}
    >
      <div
        className="yk-card-clip"
        role="img"
        aria-label={`${name}${diamondSuffix}, ${cardRarityLabel(rarity, shiny, isEvolved)}${masterBadge ? " · " + masterBadge : prestige ? " · Prestige" : ""}, ${franchise || category}`}
      >
        <div
          className="yk-card-frame"
          data-halo-color={special || masterCard ? undefined : haloColor}
        />
        {special && (
          <div className="yk-shiny-frame" data-halo-color={haloColor} />
        )}
        <div className="yk-card-interior">
          {rarity === "LR" && !sunset && <div className="yk-card-line" />}
          {image && (
            <div
              className="yk-card-art"
              data-art-layers={placeholderSrcSet || video ? "true" : undefined}
            >
              {placeholderSrcSet && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  className="yk-card-art-placeholder"
                  src={catalogueImage}
                  srcSet={placeholderSrcSet}
                  sizes={placeholderSizes}
                  width={300}
                  height={420}
                  loading={imageLoading}
                  decoding="async"
                  alt=""
                  aria-hidden="true"
                  ref={img => {
                    if (img?.complete) fitCoverSizes(img);
                  }}
                  onLoad={event => fitCoverSizes(event.currentTarget)}
                />
              )}
              {video ? (
                <>
                  <video
                    src={video}
                    width={300}
                    height={420}
                    autoPlay
                    loop
                    muted
                    playsInline
                    preload={imageLoading === "lazy" ? "metadata" : "auto"}
                    aria-hidden="true"
                    ref={watchArtReady}
                    onLoadedData={event => markArtReady(event.currentTarget)}
                    onError={event => showGifInstead(event.currentTarget)}
                  />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    {...artProps}
                    src={undefined}
                    data-gif-fallback={image}
                    alt=""
                  />
                </>
              ) : (
                <>
                  {/* Grids and details use the same original bytes for every source. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img {...artProps} alt="" />
                </>
              )}
              {cosmetics?.filter === "violet_dusk" && (
                <span className="yk-card-film-grain" aria-hidden="true" />
              )}
            </div>
          )}
          <div className="yk-card-foil" />
          {showcaseScene && showcaseScene !== "christmas" && (
            <CardShowcaseEffect scene={showcaseScene} />
          )}
          {hasChristmasEffect && (
            <CardShowcaseEffect
              scene="christmas"
              christmasMotion={christmasMotion}
            />
          )}
          {cosmetics?.animation &&
            !showcaseScene &&
            (animationName === "burned_card" ? (
              <ConsumedCardEffect />
            ) : animationName === "cracked_glass" ? (
              <CrackedGlassEffect />
            ) : (
              <div
                className="yk-card-cosmetic-motion"
                data-cosmetic-animation={animationName}
                aria-hidden="true"
              />
            ))}
          {special && <div className="yk-holo" />}
          {(evolvedStyle || lightning || reflection) && (
            <div className="yk-evolved-energy" aria-hidden="true">
              {(evolvedStyle || reflection) && (
                <span
                  className="yk-evolved-scan"
                  data-reflection-color={reflection}
                />
              )}
              {lightning && (
                <svg
                  className="yk-evolved-lightning"
                  data-lightning-color={lightning}
                  viewBox="0 0 100 140"
                  preserveAspectRatio="none"
                >
                  <g className="yk-lightning-strike">
                    <ellipse
                      className="yk-lightning-haze"
                      cx="39"
                      cy="39"
                      rx="22"
                      ry="15"
                    />
                    <path
                      className="yk-lightning-branches"
                      d="M34 21 28 26 27 32 22 33 M42 32 49 33 53 30 60 34 M55 86 49 91 44 90 43 98"
                    />
                    <path
                      className="yk-lightning-core"
                      pathLength="100"
                      d="M23 -2 25 8 30 11 28 17 34 21 35 27 42 32 40 37 47 44 45 50 49 56 46 62 52 69 51 74 56 81 55 86 61 92 58 97 62 105 60 109 64 116 63 127 67 133"
                    />
                  </g>
                  <g className="yk-lightning-corners">
                    <path d="M3 10 8 19 5 20 12 31 7 29 10 41 4 49 M8 19 14 21 17 28 M10 41 15 44 13 50" />
                    <path d="M98 2 95 10 98 8 95 20 97 17 92 29 94 36 M95 20 90 23 87 28 M92 29 87 32 85 36" />
                    <path d="M97 104 91 114 95 113 87 125 91 124 84 134 73 131 M91 114 85 115 82 121 M84 134 80 128 74 126" />
                    <path d="M3 87 9 96 5 95 12 107 7 105 10 118 4 129 M9 96 15 98 17 104 M10 118 17 121 20 128" />
                  </g>
                </svg>
              )}
            </div>
          )}
          {spots.slice(0, sparkCount).map(([left, top], i) => (
            <span
              className={`yk-sparkle${evolvedStyle ? " yk-evolved-spark" : ""}`}
              key={i}
              style={
                {
                  left: `${left}%`,
                  top: `${top}%`,
                  fontSize: i % 3 === 0 ? "9cqw" : "6cqw",
                  animationDelay: `${i * 0.37}s`
                } as CSSProperties
              }
            >
              ✦
            </span>
          ))}
          {mysteryReveal?.layers}
          <div className="yk-card-content">
            <div className="yk-card-top">
              <span className="yk-card-category" title={category}>
                {category}
              </span>
              <span className="yk-card-badges">
                <span className="yk-card-badge">
                  {rarity}
                  {rarity === "LR" && hasChristmasEffect && (
                    <span className="yk-card-santa-hat" aria-hidden="true" />
                  )}
                </span>
                {evolved && shinyLR && (
                  <span
                    className="yk-shiny-badge"
                    title="Shiny"
                    aria-label="Shiny"
                  >
                    ✦
                  </span>
                )}
                {(holo || evolved || masterBadge) && (
                  <span
                    className={`yk-shiny-badge${evolved || masterBadge ? " yk-evolved-badge" : ""}${evolved && mysteryReveal ? " " + mysteryReveal.joined : ""}`}
                    data-master={masterBadge ? "" : undefined}
                    title={
                      masterBadge ?? cardRarityLabel(rarity, shiny, isEvolved)
                    }
                  >
                    {evolved || masterBadge ? (
                      <>
                        <InfinitySymbol className="yk-evolved-symbol" />
                        {evolved && mysteryReveal?.badge}
                      </>
                    ) : (
                      "✦"
                    )}
                  </span>
                )}
                {!evolved && mysteryReveal?.badge}
                {boreal && (
                  <span className="yk-diamond-badge" aria-hidden="true" />
                )}
                {showcaseScene === "vhs" && (
                  <span className="yk-card-vhs-hud">
                    <span className="yk-card-vhs-rec" aria-hidden="true">
                      REC
                    </span>
                    {rarityAccessory}
                  </span>
                )}
              </span>
            </div>
            {categoryAccessory && (
              <div className="yk-card-category-accessory">
                {categoryAccessory}
              </div>
            )}
            {rarityAccessory && showcaseScene !== "vhs" && (
              <div className="yk-card-rarity-accessory">{rarityAccessory}</div>
            )}
            {!image && (
              <span className="yk-card-missing">
                {cardText("collectionShared.artworkUnavailable")}
              </span>
            )}
            <div className="yk-card-bottom">
              <span
                className="yk-card-name"
                data-long={masterCard && name.length > 7 ? "" : undefined}
                title={masterCard && !boreal ? name + diamondSuffix : name}
              >
                {masterCard ? (
                  <>
                    <span>{name}</span>
                    {boreal ? (
                      <span className="sr-only">{diamondSuffix}</span>
                    ) : (
                      diamondSuffix
                    )}
                  </>
                ) : (
                  name
                )}
              </span>
              {franchise && (
                <span className="yk-card-anime" title={franchise}>
                  {franchise}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>
      {boreal && (
        <span className="yk-master-stars" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
      )}
      {hasChristmasEffect && (
        <span className="yk-card-christmas-corner" aria-hidden="true" />
      )}
      {rarity === "LR" &&
        !blackoutPreview &&
        Boolean(firstLrCopy || instanceId || copyInstanceIds?.length) && (
          <FirstLrCopyBadge
            instanceId={instanceId}
            copyInstanceIds={copyInstanceIds}
            shiny={holo && !evolvedStyle}
            sunset={sunset}
            hidden={hideFirstLrBadge}
            source={firstLrCopy}
          />
        )}
      {!blackoutPreview && !mysteryReveal && (
        <MysteryEdition
          instanceId={instanceId}
          listingId={listingId}
          mysteryEdition={mysteryEdition}
          mysteryEditionChecked={mysteryEditionChecked}
        />
      )}
    </div>
  );
}

export function CardBack({
  className = "",
  cosmetic
}: {
  className?: string;
  cosmetic?: string;
}) {
  const t = useTranslations("collectionShared");
  const invocationBack = useInvocationCardBack();
  const back = cosmetic ?? invocationBack;
  const frame = invocationBackFrame(back);
  return (
    <div
      role="img"
      aria-label={t("cardBack")}
      className={`yk-card-back ${className}`}
      data-cosmetic-back={back ?? undefined}
      style={
        frame ??
        (back
          ? { backgroundImage: `url(${invocationBackImage(back)})` }
          : undefined)
      }
    />
  );
}
