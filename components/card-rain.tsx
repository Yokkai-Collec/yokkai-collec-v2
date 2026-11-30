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
  const positions = Array.from({ length: 3 }, (_, cycle) => ({
    x:
      ((index % columns) + 0.12 + random(seed + 2 + cycle * 257) * 0.76) /
      columns,
    y:
      (Math.floor(index / columns) +
        0.14 +
        random(seed + 3 + cycle * 257) * 0.72) /
      rows
  }));
  return {
    positions,
    size: 1.35 + 5.65 * depth ** 2.8,
    aspect: 0.69 + random(seed + 4) * 0.55,
    tilt: (random(seed + 5) - 0.5) * 1.8,
    opacity: 0.59 + random(seed + 6) * 0.37,
    shape: Math.floor(random(seed + 7) * 5),
    phase: random(seed + 8),
    period: 7200 + random(seed + 9) * 6200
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
  caustic.addColorStop(0, "#eaf8ff96");
  caustic.addColorStop(0.35, "#a9c7d34d");
  caustic.addColorStop(1, "#a9c7d300");
  ctx.fillStyle = caustic;
  ctx.fillRect(0, 0, 72, 72);

  const sheen = ctx.createLinearGradient(48, 38, 51, bottom + 8);
  sheen.addColorStop(0, "#ecf9ff00");
  sheen.addColorStop(0.48, "#ebf8ffe8");
  sheen.addColorStop(1, "#b3dbee8c");
  ctx.strokeStyle = sheen;
  ctx.lineWidth = 3;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(56, 39);
  ctx.quadraticCurveTo(55, bottom - 4, 39 + lean * 0.3, bottom);
  ctx.stroke();
  ctx.restore();
  return sprite;
}

let sprites: HTMLCanvasElement[] | undefined;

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

    function paint(now: number) {
      if (!ctx || !width || !height) return;
      ctx.clearRect(0, 0, width, height);
      for (const drop of drops) {
        const age = motion.matches
          ? drop.period / 2
          : now + drop.period * drop.phase;
        const cycle = Math.floor(age / drop.period);
        const elapsed = age % drop.period;
        const arrive = smooth(elapsed / 380);
        const fade = smooth((drop.period - elapsed - 550) / 1700);
        if (arrive * fade === 0) continue;
        const position = drop.positions[cycle % drop.positions.length];
        const spread = Math.sin(arrive * Math.PI);
        const radiusX =
          drop.size * scale * (0.68 + arrive * 0.32 + spread * 0.18);
        const radiusY = radiusX * drop.aspect * (1 - spread * 0.25);
        ctx.save();
        ctx.translate(width * position.x, height * position.y);
        ctx.rotate(drop.tilt);
        ctx.globalAlpha = drop.opacity * arrive * fade;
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
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    resize();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      motion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [visible]);

  return (
    <canvas ref={ref} className="yk-card-rain-canvas" aria-hidden="true" />
  );
}
