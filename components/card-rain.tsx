"use client";

import { useEffect, useRef } from "react";

const random = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

const glassDropCount = 68;
const passingDropCount = 20;
const drops = Array.from(
  { length: glassDropCount + passingDropCount },
  (_, index) => {
    const seed = index * 9;
    const depth = random(seed + 1);
    const sticks = index < glassDropCount;
    const landing = sticks ? 0.09 + 0.88 * random(seed + 2) : 1.07;
    const flight = (765 + (1 - depth) * 510) * (0.55 + 0.45 * landing);
    const hold = sticks ? 2600 + 3000 * random(seed + 3) : 0;
    return {
      x: 0.04 + random(seed + 4) * 0.92,
      landing,
      flight,
      hold,
      period: flight + hold + 150 + random(seed + 5) * 620,
      phase: random(seed + 6),
      size: 1.05 + 4.0 * depth ** 2.4,
      drift: 0.019 + random(seed + 7) * 0.04,
      width: 0.86 + random(seed + 8) * 0.27
    };
  }
);

function createFallingDrop() {
  const sprite = document.createElement("canvas");
  sprite.width = 24;
  sprite.height = 60;
  const ctx = sprite.getContext("2d");
  if (!ctx) return sprite;

  const light = ctx.createLinearGradient(0, 0, 14, 58);
  light.addColorStop(0, "#b7cbd800");
  light.addColorStop(0.47, "#a0b8c545");
  light.addColorStop(0.79, "#d1e5f3be");
  light.addColorStop(1, "#e3f0f8ee");
  ctx.fillStyle = light;
  ctx.beginPath();
  ctx.moveTo(11, 0);
  ctx.bezierCurveTo(13, 22, 20, 45, 16, 54);
  ctx.bezierCurveTo(13, 64, 6, 55, 7, 47);
  ctx.bezierCurveTo(8, 34, 10, 17, 11, 0);
  ctx.fill();
  return sprite;
}

function createGlassDrop() {
  const sprite = document.createElement("canvas");
  sprite.width = 48;
  sprite.height = 48;
  const ctx = sprite.getContext("2d");
  if (!ctx) return sprite;

  const lens = ctx.createLinearGradient(16, 4, 31, 42);
  lens.addColorStop(0, "#1d292f9c");
  lens.addColorStop(0.42, "#829da820");
  lens.addColorStop(0.69, "#9caeb10c");
  lens.addColorStop(1, "#142429af");
  ctx.fillStyle = lens;
  ctx.beginPath();
  ctx.moveTo(21, 9);
  ctx.bezierCurveTo(30, 7, 40, 16, 39, 26);
  ctx.bezierCurveTo(38, 37, 29, 43, 17, 39);
  ctx.bezierCurveTo(5, 35, 7, 24, 11, 18);
  ctx.bezierCurveTo(14, 13, 16, 10, 21, 9);
  ctx.fill();

  ctx.lineCap = "round";
  ctx.strokeStyle = "#e4f1fae0";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(29, 37);
  ctx.quadraticCurveTo(35, 34, 36, 28);
  ctx.stroke();
  return sprite;
}

export function CardRain({ visible }: { visible: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const falling = createFallingDrop();
    const glass = createGlassDrop();
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0;
    let height = 0;
    let scale = 1;
    let frame = 0;
    let last = 0;

    function paint(now: number) {
      if (!ctx || !width) return;
      ctx.clearRect(0, 0, width, height);
      for (const drop of drops) {
        const elapsed = motion.matches
          ? drop.flight + drop.hold * 0.3
          : (now + drop.period * drop.phase) % drop.period;
        const size = drop.size * scale;

        if (elapsed < drop.flight) {
          const age = elapsed / drop.flight;
          const y = height * (-0.075 + (drop.landing + 0.075) * age ** 1.25);
          const x = width * (drop.x - drop.drift * (1 - age));
          const length = size * (2.1 + age * 2.4);
          ctx.globalAlpha = 0.82;
          ctx.drawImage(
            falling,
            x - size * 0.57,
            y - length,
            size * 1.14,
            length
          );
          continue;
        }

        const onGlass = elapsed - drop.flight;
        if (onGlass >= drop.hold) continue;
        const x = width * drop.x;
        const y = height * drop.landing;
        const flatten = 0.28 * Math.exp(-onGlass / 105);
        const radiusX = size * (drop.width + flatten);
        const radiusY = size * (1 - flatten);
        ctx.globalAlpha = Math.min(0.93, (drop.hold - onGlass) / 440);
        ctx.drawImage(
          glass,
          x - radiusX,
          y - radiusY,
          radiusX * 2,
          radiusY * 2
        );
      }
      ctx.globalAlpha = 1;
    }

    function tick(now: number) {
      if (now - last >= 30) {
        paint(now);
        last = now;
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
      const box = canvas.getBoundingClientRect();
      width = Math.max(1, box.width);
      height = Math.max(1, box.height);
      scale = Math.max(0.72, Math.min(1.7, width / 155));
      const ratio = Math.min(devicePixelRatio || 1, 1.5, 420 / width);
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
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
