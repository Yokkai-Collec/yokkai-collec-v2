"use client";

import { formatLicenseName } from "@/lib/ui/license-name";
import { useTranslations } from "next-intl";
import { CardShowcaseEffect } from "@/components/card-showcase-effect";
import { useInvocationCardBack } from "@/components/invocation-card-back";

import { cardRarityLabel } from "@/lib/ui/card-rarity-label";
import {
  invocationBackFrame,
  invocationBackImage
} from "@/lib/ui/booster-opening-document";
import type { FirstLrCopySource } from "@/lib/data/first-lr-copies";
import { useEffect, useState } from "react";
import type { CSSProperties, ReactNode, SyntheticEvent } from "react";
import type { Rarity } from "@/lib/data/cards";
import {
  CARD_COSMETIC_DISPLAY,
  cosmeticNameId,
  type CardCosmeticLoadout
} from "@/lib/ui/card-cosmetics";
import "@/styles/cards.css";

export type YokaiCardProps = {
  id?: string;
  rarity: Rarity;
  instanceId?: string;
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
  className?: string;
  fallbackImage?: string;
  catalogueImage?: string;
  imageSizes?: string;
  imageLoading?: "lazy" | "eager";
  categoryAccessory?: ReactNode;
  rarityAccessory?: ReactNode;
  cosmetics?: CardCosmeticLoadout;
};
// Grid size for card tiles: about 190 px on desktop, 2 columns on phones.
export const GRID_CARD_IMAGE_SIZES =
  "(max-width: 640px) 46vw, (max-width: 1024px) 30vw, 190px";
// Widths allowed by the Next image optimizer (imageSizes + deviceSizes). The
// large ones are only picked for landscape art (see fitCoverSizes).
const GRID_CARD_WIDTHS = [256, 384, 640, 1080, 1920];

const lightningStrikes = [
  {
    glow: [39, 39, 22, 15],
    core: "M23 -2 25 8 30 11 28 17 34 21 35 27 42 32 40 37 47 44 45 50 49 56 46 62 52 69 51 74 56 81 55 86 61 92 58 97 62 105 60 109 64 116 63 127 67 133",
    branches:
      "M34 21 28 26 27 32 22 33 20 41 15 44 13 54 M42 32 49 33 53 30 60 34 64 32 69 38 77 40 80 46 M60 34 64 40 64 45 70 51 M49 56 55 55 59 61 66 64 67 70 73 75 79 74 86 83 M66 64 73 62 78 66 83 64 M55 86 49 91 44 90 43 98 37 102 36 111"
  },
  {
    glow: [72, 33, 20, 12],
    core: "M101 10 92 14 89 21 85 20 81 29 74 29 70 36 71 41 64 47 65 52 59 57 57 64 51 66 52 73 45 80 47 84 41 91 43 96 37 103 39 111 34 117 35 122",
    branches:
      "M81 29 85 34 84 40 90 44 87 49 92 55 M70 36 65 32 61 33 57 28 50 29 46 23 40 20 38 14 M57 28 55 35 50 38 49 44 M64 47 71 49 74 56 81 58 85 65 90 66 94 72 M74 56 69 61 72 67 69 73 M51 66 42 64 39 69 32 70 26 77 22 75 13 82 M39 69 37 63 33 59 M41 91 46 96 46 101 53 106 56 113"
  },
  {
    glow: [26, 78, 21, 16],
    core: "M-2 95 5 90 10 91 14 84 20 85 25 79 28 80 34 72 40 73 44 66 48 65 51 58 57 57 59 50 66 48 68 42 72 43 77 37 75 32 81 29 83 23 90 20 92 13",
    branches:
      "M14 84 12 77 15 73 11 68 13 61 M25 79 28 86 34 86 36 93 42 97 44 105 49 109 M36 93 42 92 47 95 55 93 61 99 M44 66 40 61 41 54 36 49 37 44 30 40 27 33 M36 49 31 50 25 47 20 49 M59 50 63 55 67 55 71 61 77 60 82 66 89 66 M77 37 86 40 90 37 96 40"
  }
] as const;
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
    /^\/assets\/events\/blackout\/cards\/[a-z0-9-]+\.webp$/.test(
      catalogueImage ?? image ?? ""
    )
  );
}

export function YokaiCard({
  id,
  rarity,
  instanceId,
  copyInstanceIds,
  firstLrCopy,
  hideFirstLrBadge = false,
  shiny = false,
  isEvolved = false,
  name,
  image,
  category,
  anime,
  animated = true,
  imageLoading = "lazy",
  className = "",
  fallbackImage,
  catalogueImage,
  imageSizes,
  categoryAccessory,
  rarityAccessory,
  cosmetics
}: YokaiCardProps) {
  const blackoutPreview = id?.startsWith("blackout-") ?? false;
  const blackout = isBlackoutCard({ id, image, catalogueImage });
  const t = useTranslations("collectionShared");
  const sunset = /^\/assets\/events\/gta-sunset\/(?:jason|lucia)\.png$/.test(
    catalogueImage ?? image ?? ""
  );
  const holo = shiny && (rarity === "SSR" || rarity === "LR");
  const evolved =
    (isEvolved || (shiny && rarity === "SSR")) &&
    (rarity === "SSR" || rarity === "LR");
  const evolvedStyle =
    (evolved || (blackout && rarity === "LR")) && !(shiny && rarity === "LR");
  const special = holo || evolvedStyle;
  const animationStyle = cosmetics?.animation
    ? CARD_COSMETIC_DISPLAY[cosmetics.animation]
    : undefined;
  const lightning = animationStyle?.lightningColor;
  const reflection = animationStyle?.reflectionColor;
  const showcaseScene = animationStyle?.showcaseScene;
  const haloColor = animationStyle?.frameHalo
    ? (animationStyle.haloColor ?? "spectral")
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
      data-cosmetic-filter={cosmetics?.filter}
      data-sunset={sunset || undefined}
      data-blackout={blackout || undefined}
      className={`yk-card yk-rarity-${rarity} ${evolvedStyle ? "yk-evolved" : holo ? "yk-shiny" : ""} ${animated ? "yk-animated" : ""} ${className}`}
    >
      <div
        className="yk-card-clip"
        role="img"
        aria-label={`${name}, ${cardRarityLabel(rarity, shiny, isEvolved)}, ${franchise || category}`}
      >
        <div
          className="yk-card-frame"
          data-halo-color={special ? undefined : haloColor}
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
          {showcaseScene && <CardShowcaseEffect scene={showcaseScene} />}
          {cosmetics?.animation &&
            !lightning &&
            !reflection &&
            !showcaseScene &&
            (cosmeticNameId(cosmetics.animation) === "burned_card" ? (
              <ConsumedCardEffect />
            ) : (
              <div
                className="yk-card-cosmetic-motion"
                data-cosmetic-animation={cosmeticNameId(cosmetics.animation)}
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
                  {lightningStrikes.map(({ core, branches, glow }) => (
                    <g className="yk-lightning-strike" key={core}>
                      <ellipse
                        className="yk-lightning-haze"
                        cx={glow[0]}
                        cy={glow[1]}
                        rx={glow[2]}
                        ry={glow[3]}
                      />
                      <path className="yk-lightning-branches" d={branches} />
                      <path
                        className="yk-lightning-core"
                        pathLength="100"
                        d={core}
                      />
                    </g>
                  ))}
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
          <div className="yk-card-content">
            <div className="yk-card-top">
              <span className="yk-card-category" title={category}>
                {category}
              </span>
              <span className="yk-card-badges">
                <span className="yk-card-badge">{rarity}</span>
                {evolved && shiny && rarity === "LR" && (
                  <span
                    className="yk-shiny-badge"
                    title="Shiny"
                    aria-label="Shiny"
                  >
                    ✧
                  </span>
                )}
                {(holo || evolved) && (
                  <span
                    className={`yk-shiny-badge${evolved ? " yk-evolved-badge" : ""}`}
                    title={cardRarityLabel(rarity, shiny, isEvolved)}
                  >
                    {evolved ? (
                      <svg
                        className="yk-evolved-symbol"
                        viewBox="0 4 24 16"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M6 16c5 0 7-8 12-8a4 4 0 0 1 0 8c-5 0-7-8-12-8a4 4 0 1 0 0 8Z" />
                      </svg>
                    ) : (
                      "✦"
                    )}
                  </span>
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
              <span className="yk-card-missing">{t("artworkUnavailable")}</span>
            )}
            <div className="yk-card-bottom">
              <span className="yk-card-name" title={name}>
                {name}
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
