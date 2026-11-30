"use client";

import { useEffect, useRef } from "react";

const random = (seed: number) => {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
};

const beads = Array.from({ length: 55 }, (_, index) => {
  const seed = index * 5;
  return {
    x: 0.035 + 0.93 * random(seed + 1),
    y: 0.055 + 0.89 * random(seed + 2),
    size: 0.7 + 3.35 * random(seed + 3) ** 2.6,
    tilt: (random(seed + 4) - 0.5) * 1.7
  };
});

const streams = [
  { x: 0.065, phase: 0.04, period: 6.4, length: 0.66, width: 1.8 },
  {
    x: 0.19,
    phase: 0.34,
    period: 7.1,
    length: 0.83,
    width: 2.75,
    fork: [0.24, 0.57, 0.042]
  },
  { x: 0.32, phase: 0.77, period: 8.2, length: 0.45, width: 1.35 },
  {
    x: 0.44,
    phase: 0.18,
    period: 6.5,
    length: 0.77,
    width: 2.45,
    fork: [0.31, 0.72, -0.049]
  },
  { x: 0.6, phase: 0.58, period: 8.6, length: 0.88, width: 2.8 },
  { x: 0.73, phase: 0.87, period: 5.6, length: 0.43, width: 1.6 },
  {
    x: 0.84,
    phase: 0.44,
    period: 7.5,
    length: 0.76,
    width: 3.1,
    fork: [0.17, 0.52, 0.033]
  },
  { x: 0.94, phase: 0.24, period: 8.0, length: 0.59, width: 1.65 }
].map((stream, index) => {
  const widthSamples = Array.from({ length: 128 }, (_, point) =>
    random(index * 157 + point * 3 + 5)
  );
  const bendSamples = Array.from({ length: 128 }, (_, point) =>
    random(index * 137 + point * 3 + 9)
  );
  return { ...stream, widthSamples, bendSamples };
});

function sampleTrack(samples: number[], position: number, frequency: number) {
  const offset = (position + 0.2) * frequency;
  const index = Math.floor(offset);
  const t = offset - index;
  const blend = t * t * (3 - 2 * t);
  return samples[index] + (samples[index + 1] - samples[index]) * blend;
}

type RivuletPoint = { x: number; y: number; radius: number };

function drawRivulet(ctx: CanvasRenderingContext2D, points: RivuletPoint[]) {
  function ribbon(offset: number, width: number, color: string) {
    ctx.beginPath();
    for (const { x, y, radius } of points)
      ctx.lineTo(x + radius * (offset - width), y);
    for (let index = points.length - 1; index >= 0; index--) {
      const { x, y, radius } = points[index];
      ctx.lineTo(x + radius * (offset + width), y);
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  ribbon(0, 1.15, "#50686e30");
  ribbon(0.76, 0.57, "#071518c4");
  ribbon(-0.8, 0.33, "#ebf3f2b0");
}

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

      for (const stream of streams) {
        const age = (now / (stream.period * 1000) + stream.phase) % 1;
        const progress =
          age * 1.52 -
          0.045 +
          0.044 * Math.sin(age * Math.PI * 6) +
          0.038 * Math.sin(age * Math.PI * 2);
        const start = Math.max(-0.035, progress - stream.length);
        const end = Math.min(progress, 1.015);
        if (end <= start) continue;
        const size = stream.width * scale;
        const xAt = (position: number) =>
          width *
          (stream.x +
            (sampleTrack(stream.bendSamples, position, 8) - 0.5) * 0.086 +
            (sampleTrack(stream.bendSamples, position, 29) - 0.5) * 0.022);
        const opacity = Math.min(1, age * 22, (1 - age) * 7);

        const count = Math.max(2, Math.ceil((end - start) * 78));
        const points = Array.from({ length: count + 1 }, (_, index) => {
          const offset = index / count;
          const position = start + (end - start) * offset;
          const taper = Math.min(1, offset * 8) * 0.76 + 0.24;
          const ripple = sampleTrack(stream.widthSamples, position, 36);
          return {
            x: xAt(position),
            y: position * height,
            radius: size * taper * (0.3 + ripple * 0.57)
          };
        });
        if (stream.fork) {
          const [split, join, drift] = stream.fork;
          const fork = points.filter(
            point => point.y > split * height && point.y < join * height
          );
          if (fork.length >= 2) {
            ctx.globalAlpha = opacity * 0.72;
            drawRivulet(
              ctx,
              fork.map(point => {
                const bend = Math.sin(
                  (Math.PI * (point.y / height - split)) / (join - split)
                );
                return {
                  ...point,
                  x: point.x + width * drift * bend,
                  radius: point.radius * 0.49
                };
              })
            );
          }
        }
        ctx.globalAlpha = opacity;
        drawRivulet(ctx, points);
        if (progress <= 1.015) {
          ctx.drawImage(
            drop,
            xAt(progress) - size,
            progress * height - size,
            size * 2,
            size * 2.55
          );
        }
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
