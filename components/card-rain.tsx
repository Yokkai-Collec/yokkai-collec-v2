"use client";

import { useEffect, useRef } from "react";

const random = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

function smooth(value: number) {
  const progress = Math.max(0, Math.min(1, value));
  return progress * progress * (3 - 2 * progress);
}

const columns = 9;
const rows = 9;
const drops = Array.from({ length: columns * rows }, (_, index) => {
  const seed = index * 9;
  const depth = random(seed + 1);
  const row = Math.floor(index / columns);
  const slides = row < rows - 1 && index % 5 === 1 && depth > 0.6;
  const positions = Array.from({ length: 3 }, (_, cycle) => ({
    x:
      ((index % columns) + 0.12 + random(seed + 2 + cycle * 257) * 0.76) /
      columns,
    y: (row + 0.14 + random(seed + 3 + cycle * 257) * 0.72) / rows
  }));
  return {
    positions,
    size: 1.35 + 5.65 * depth ** 2.8,
    aspect: 0.69 + random(seed + 4) * 0.55,
    tilt: (random(seed + 5) - 0.5) * 1.8,
    opacity: 0.59 + random(seed + 6) * 0.37,
    shape: Math.floor(random(seed + 7) * 5),
    phase: random(seed + 8),
    period: 7200 + random(seed + 9) * 6200,
    arrival: 240 + random(seed + 1031) * 240,
    release: 1100 + random(seed + 7151) * 1300,
    slideDistance: slides ? 0.048 + random(seed + 2093) * 0.047 : 0,
    slideDuration: 800 + random(seed + 6389) * 450,
    slidesToBottom: slides && row >= 2 && index % 20 === 11
  };
});

function createGlassDrop(variant: number) {
  const sprite = document.createElement("canvas");
  sprite.width = sprite.height = 72;
  const ctx = sprite.getContext("2d");
  if (!ctx) return sprite;

  const lean = (random(variant * 7 + 1) - 0.5) * 13;
  const shoulder = (random(variant * 7 + 2) - 0.5) * 12;
  const bottom = 60 + (random(variant * 7 + 3) - 0.5) * 10;
  const outline = new Path2D();
  outline.moveTo(33 + lean, 9);
  outline.bezierCurveTo(45 + lean, 7, 53, 19 + shoulder, 59, 32);
  outline.bezierCurveTo(64, 46, 56, bottom + 1, 42, bottom + 3);
  outline.bezierCurveTo(30, bottom + 7, 14, 55, 11, 45);
  outline.bezierCurveTo(8, 34, 13, 24 - shoulder, 19, 18);
  outline.bezierCurveTo(24, 13, 27 + lean, 9, 33 + lean, 9);

  // A dark meniscus and a soft bright caustic frame the transparent center.
  const volume = ctx.createRadialGradient(34 + lean, 30, 8, 35, 33, 35);
  volume.addColorStop(0, "#bdd5de06");
  volume.addColorStop(0.52, "#7f9da813");
  volume.addColorStop(0.78, "#172e3861");
  volume.addColorStop(1, "#050e13d6");
  ctx.shadowColor = "#07131984";
  ctx.shadowOffsetX = 1.5;
  ctx.shadowOffsetY = 2.8;
  ctx.shadowBlur = 3;
  ctx.fillStyle = volume;
  ctx.fill(outline);
  ctx.shadowColor = "transparent";

  ctx.save();
  ctx.clip(outline);
  const caustic = ctx.createRadialGradient(47, 58, 0, 47, 57, 26);
  caustic.addColorStop(0, "#eaf8ff85");
  caustic.addColorStop(0.35, "#a9c7d333");
  caustic.addColorStop(1, "#a9c7d300");
  ctx.fillStyle = caustic;
  ctx.fillRect(0, 0, 72, 72);

  const sheen = ctx.createLinearGradient(48, 38, 51, bottom + 8);
  sheen.addColorStop(0, "#ecf9ff00");
  sheen.addColorStop(0.48, "#ebf8ffe8");
  sheen.addColorStop(1, "#b3dbee8c");
  ctx.strokeStyle = sheen;
  ctx.lineWidth = 2.4;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(56, 39);
  ctx.quadraticCurveTo(55, bottom - 4, 39 + lean * 0.3, bottom);
  ctx.stroke();
  ctx.restore();
  return sprite;
}

let sprites: HTMLCanvasElement[] | undefined;

function canSample(source: HTMLImageElement | HTMLVideoElement) {
  return source instanceof HTMLVideoElement
    ? source.readyState >= 2
    : source.complete && source.naturalWidth > 0;
}

function projectArtwork(
  art: Element | null | undefined,
  width: number,
  height: number
) {
  if (!art || !width || !height) return;
  const video = art.querySelector("video");
  const image = [...art.querySelectorAll("img")].reverse().find(canSample);
  const source = video && canSample(video) ? video : image;
  if (!source) return;

  const sourceWidth =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source.naturalWidth;
  const sourceHeight =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source.naturalHeight;
  if (!sourceWidth || !sourceHeight) return;

  const position = getComputedStyle(source).objectPosition.split(" ");
  const fraction = (value?: string) =>
    value?.endsWith("%") ? parseFloat(value) / 100 : 0.5;
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  return {
    source,
    scale,
    left: (width - sourceWidth * scale) * fraction(position[0]),
    top: (height - sourceHeight * scale) * fraction(position[1]),
    filter: getComputedStyle(art).filter
  };
}

function refractArtwork(
  ctx: CanvasRenderingContext2D,
  art: NonNullable<ReturnType<typeof projectArtwork>>,
  x: number,
  y: number,
  radiusX: number,
  radiusY: number,
  tilt: number,
  opacity: number
) {
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(x, y, radiusX * 0.67, radiusY * 0.7, tilt, 0, Math.PI * 2);
  ctx.clip();
  ctx.globalAlpha = opacity;
  ctx.filter = art.filter;
  ctx.drawImage(
    art.source,
    (x - art.left - radiusX * 0.38) / art.scale,
    (y - art.top - radiusY * 1.02) / art.scale,
    (radiusX * 1.32) / art.scale,
    (radiusY * 1.38) / art.scale,
    x - radiusX * 0.84,
    y - radiusY * 0.84,
    radiusX * 1.68,
    radiusY * 1.68
  );
  ctx.restore();
}

export function CardRain({ visible }: { visible: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const glass = (sprites ??= Array.from({ length: 5 }, (_, index) =>
      createGlassDrop(index)
    ));
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0;
    let height = 0;
    let scale = 1;
    let frame = 0;
    let lastPaint = 0;
    const interior = canvas.closest(".yk-card-interior");
    const card = interior?.closest(".yk-card");
    let artwork: ReturnType<typeof projectArtwork>;

    function paint(now: number) {
      if (!ctx || !width || !height) return;
      ctx.clearRect(0, 0, width, height);
      const sample = artwork && canSample(artwork.source) ? artwork : undefined;
      const reducedMotion = motion.matches;
      for (const drop of drops) {
        const age = reducedMotion
          ? drop.period / 2
          : now + drop.period * drop.phase;
        const cycle = Math.floor(age / drop.period);
        const elapsed = age % drop.period;
        const arrive = smooth(elapsed / drop.arrival);
        const fade = smooth((drop.period - elapsed - 550) / drop.release);
        if (arrive * fade === 0) continue;
        const position = drop.positions[cycle % drop.positions.length];
        const spread = Math.sin(arrive * Math.PI);
        const radiusX =
          drop.size * scale * (0.68 + arrive * 0.32 + spread * 0.18);
        const radiusY = radiusX * drop.aspect * (1 - spread * 0.25);
        let x = width * position.x;
        let y = height * position.y;
        if (!reducedMotion && drop.slideDistance > 0) {
          const distance = drop.slidesToBottom
            ? Math.max(0, height - Math.max(radiusX, radiusY) - y)
            : width * drop.slideDistance;
          const duration = drop.slidesToBottom
            ? 650 + (distance / height) * 4600
            : drop.slideDuration;
          const start = drop.slidesToBottom
            ? drop.period - drop.release - 800 - duration
            : drop.period * 0.45;
          const progress = smooth((elapsed - start) / duration);
          x += Math.min(distance, width * 0.12) * drop.tilt * 0.14 * progress;
          y += distance * progress;
        }
        const opacity = drop.opacity * arrive * fade;
        if (sample && drop.size > 3.9) {
          const edgeFade = smooth(Math.min(y, height - y) / (height * 0.18));
          refractArtwork(
            ctx,
            sample,
            x,
            y,
            radiusX,
            radiusY,
            drop.tilt,
            opacity * edgeFade * 0.56
          );
        }
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(drop.tilt);
        ctx.globalAlpha = opacity;
        ctx.drawImage(
          glass[drop.shape],
          -radiusX,
          -radiusY,
          radiusX * 2,
          radiusY * 2
        );
        ctx.restore();
      }
    }

    function tick(now: number) {
      if (now - lastPaint >= 30) {
        paint(now);
        lastPaint = now;
      }
      frame = requestAnimationFrame(tick);
    }

    function sync() {
      cancelAnimationFrame(frame);
      artwork = projectArtwork(
        interior?.querySelector(".yk-card-art"),
        width,
        height
      );
      paint(performance.now());
      if (visible && !document.hidden && !motion.matches)
        frame = requestAnimationFrame(tick);
    }

    function resize() {
      if (!canvas || !ctx) return;
      ({ width, height } = canvas.getBoundingClientRect());
      if (width <= 0 || height <= 0) return;

      const ratio = Math.min(devicePixelRatio || 1, 1.5, 420 / width);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      scale = Math.max(0.72, Math.min(1.8, width / 165));
      sync();
    }

    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    const filter = new MutationObserver(sync);
    if (card)
      filter.observe(card, { attributeFilter: ["data-cosmetic-filter"] });
    interior?.addEventListener("load", sync, true);
    interior?.addEventListener("loadeddata", sync, true);
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    resize();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      filter.disconnect();
      interior?.removeEventListener("load", sync, true);
      interior?.removeEventListener("loadeddata", sync, true);
      motion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [visible]);

  return (
    <canvas ref={ref} className="yk-card-rain-canvas" aria-hidden="true" />
  );
}
