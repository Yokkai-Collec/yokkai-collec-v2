"use client";

import { useEffect, useRef } from "react";

const random = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

const beads = Array.from({ length: 32 }, (_, index) => {
  const seed = index * 5;
  return {
    x: 0.035 + 0.93 * random(seed + 1),
    y: 0.055 + 0.89 * random(seed + 2),
    size: 0.85 + 2.75 * random(seed + 3) ** 2,
    tilt: (random(seed + 4) - 0.5) * 1.7
  };
});

const streams = [
  { x: 0.08, phase: 0.04, period: 4.8, length: 0.13, width: 2.3 },
  { x: 0.18, phase: 0.34, period: 5.6, length: 0.22, width: 3.0 },
  { x: 0.32, phase: 0.77, period: 6.4, length: 0.1, width: 1.7 },
  { x: 0.46, phase: 0.18, period: 5.1, length: 0.17, width: 2.9 },
  { x: 0.61, phase: 0.58, period: 6.7, length: 0.24, width: 3.2 },
  { x: 0.74, phase: 0.87, period: 4.4, length: 0.09, width: 1.7 },
  { x: 0.86, phase: 0.44, period: 5.9, length: 0.25, width: 3.55 },
  { x: 0.95, phase: 0.24, period: 6.8, length: 0.14, width: 2.2 }
];

function createDroplet() {
  const sprite = document.createElement("canvas");
  sprite.width = 48;
  sprite.height = 56;
  const ctx = sprite.getContext("2d");
  if (!ctx) return sprite;

  const lens = ctx.createRadialGradient(30, 32, 2, 23, 27, 24);
  lens.addColorStop(0, "#c1d6db05");
  lens.addColorStop(0.5, "#45637112");
  lens.addColorStop(0.78, "#15262d55");
  lens.addColorStop(1, "#040a0c91");
  ctx.fillStyle = lens;
  ctx.beginPath();
  ctx.moveTo(24, 6);
  ctx.bezierCurveTo(36, 7, 41, 20, 41, 31);
  ctx.bezierCurveTo(40, 46, 29, 52, 17, 47);
  ctx.bezierCurveTo(8, 43, 5, 34, 8, 22);
  ctx.bezierCurveTo(10, 14, 18, 7, 24, 6);
  ctx.fill();
  ctx.lineCap = "round";

  // Opposite highlights give the clear bead volume over light and dark art.
  ctx.strokeStyle = "#eaf7fbbf";
  ctx.lineWidth = 3.6;
  ctx.beginPath();
  ctx.moveTo(12, 20);
  ctx.quadraticCurveTo(15, 12, 23, 10);
  ctx.stroke();
  ctx.strokeStyle = "#f5fcfbee";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(29, 45);
  ctx.quadraticCurveTo(36, 41, 37, 35);
  ctx.stroke();
  return sprite;
}

export function CardRain({ visible }: { visible: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const drop = createDroplet();
    const still = document.createElement("canvas");
    const stillCtx = still.getContext("2d");
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0;
    let height = 0;
    let scale = 1;
    let frame = 0;
    let last = 0;

    function paint(now: number) {
      if (!ctx || !width) return;
      ctx.clearRect(0, 0, width, height);
      ctx.drawImage(still, 0, 0, width, height);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";

      for (const stream of streams) {
        const age = (now / (stream.period * 1000) + stream.phase) % 1;
        const progress =
          age * 1.29 -
          0.13 +
          Math.sin(age * Math.PI * 6) * 0.038 +
          Math.sin(age * Math.PI * 2) * 0.04;
        const end = progress * height;
        const xAt = (position: number) =>
          width *
          (stream.x +
            Math.sin(position * 11 + stream.phase * 8) * 0.015 +
            Math.sin(position * 31 + stream.phase * 3) * 0.004);
        const start = Math.max(-0.13, progress - stream.length);
        const size = stream.width * scale;
        const opacity = Math.min(1, age * 18, (1 - age) * 15);
        ctx.globalAlpha = opacity;

        for (let segment = 0; segment < 8; segment++) {
          const from = start + (progress - start) * (segment / 8);
          const to = start + (progress - start) * ((segment + 1) / 8);
          const thickness = size * (0.12 + (segment / 8) ** 1.7 * 0.5);
          const fromX = xAt(from);
          const toX = xAt(to);
          ctx.lineWidth = thickness * 1.65;
          ctx.strokeStyle = "#06151bb5";
          ctx.beginPath();
          ctx.moveTo(fromX, from * height);
          ctx.lineTo(toX, to * height);
          ctx.stroke();

          ctx.lineWidth = Math.max(0.32, thickness * 0.66);
          ctx.strokeStyle = "#dae9efa4";
          ctx.beginPath();
          ctx.moveTo(fromX - thickness * 0.38, from * height);
          ctx.lineTo(toX - thickness * 0.38, to * height);
          ctx.stroke();
        }

        const x = xAt(progress);
        ctx.drawImage(
          drop,
          x - size * 0.88,
          end - size * 1.1,
          size * 1.76,
          size * 2.2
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
      paint(motion.matches ? 3300 : performance.now());
      if (visible && !document.hidden && !motion.matches)
        frame = requestAnimationFrame(tick);
    }

    function resize() {
      if (!canvas || !ctx || !stillCtx) return;
      const box = canvas.getBoundingClientRect();
      width = Math.max(1, box.width);
      height = Math.max(1, box.height);
      scale = Math.max(0.72, Math.min(1.7, width / 155));
      const ratio = Math.min(devicePixelRatio || 1, 1.5, 420 / width);
      still.width = canvas.width = Math.round(width * ratio);
      still.height = canvas.height = Math.round(height * ratio);
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      stillCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
      for (const bead of beads) {
        const size = bead.size * scale;
        stillCtx.save();
        stillCtx.translate(width * bead.x, height * bead.y);
        stillCtx.rotate(bead.tilt);
        stillCtx.drawImage(drop, -size, -size, size * 2, size * 2);
        stillCtx.restore();
      }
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
