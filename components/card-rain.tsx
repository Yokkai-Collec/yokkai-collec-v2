"use client";

import { useEffect, useRef } from "react";

const random = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

const drops = Array.from({ length: 36 }, (_, index) => {
  const seed = index * 7;
  const depth = random(seed + 1);
  return {
    x: (index + 0.1 + 0.8 * random(seed + 2)) / 36,
    phase: random(seed + 3),
    size: 1.35 + 4.2 * depth ** 2,
    period: 2 + (1 - depth) * 2.1 + random(seed + 4) * 0.45,
    stretch: 1.1 + depth * 0.24,
    drift: (random(seed + 5) - 0.5) * 0.05,
    opacity: 0.6 + depth * 0.4
  };
});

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
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0;
    let height = 0;
    let scale = 1;
    let frame = 0;
    let last = 0;

    function paint(now: number) {
      if (!ctx || !width) return;
      ctx.clearRect(0, 0, width, height);
      for (const bead of drops) {
        const age = (now / (bead.period * 1000) + bead.phase) % 1;
        const y = height * (age * (0.92 + age * 0.23) - 0.075);
        const x = width * (bead.x + bead.drift * (age - 0.5));
        const radius = bead.size * scale;
        const dropHeight = radius * (bead.stretch + age * 0.15);

        ctx.globalAlpha = bead.opacity;
        ctx.drawImage(
          drop,
          x - radius,
          y - dropHeight,
          radius * 2,
          dropHeight * 2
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
