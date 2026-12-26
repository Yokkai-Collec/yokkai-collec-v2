import type { CSSProperties } from "react";
import s from "./signature.module.css";

// Points along the hook, stem and diamond of the seal in a 100 × 140 card.
const glyph = [
  [40, 55],
  [42, 50],
  [47, 46],
  [53, 46],
  [59, 48],
  [61, 54],
  [59, 59],
  [52, 64],
  [49, 68],
  [49, 71],
  [48, 79]
];
const sparks = Array.from({ length: 90 }, (_, i) => {
  const [x, y] = glyph[i % glyph.length];
  const angle = i * 2.39996;
  return {
    x: x + 3 * Math.cos(angle),
    y: y + 3 * Math.sin(angle),
    angle,
    distance: 25 + ((i * 17) % 49),
    start: 3 + (81 - y) * 0.49 + (i % 5),
    size: i % 7 === 0 ? 1.65 : 0.42 + (i % 4) * 0.13
  };
});

// Scrub on the same timeline as the mask, including interrupted hovers.
function stardust(progress: number, infinity: boolean) {
  const paths = ["", ""];
  for (const [i, p] of sparks.entries()) {
    if (!infinity && i >= 60) break;
    const t = (progress - p.start) / (infinity ? 52 : 42);
    if (t <= 0 || t >= 1) continue;
    const r = p.distance * (1 - (1 - t) ** 2);
    const a = p.angle + t * (infinity ? 1.6 : 0.85);
    const x = p.x + r * Math.cos(a);
    const y = p.y + r * Math.sin(a) - t * 9;
    const size = p.size * Math.min(1, t * 9) * (1 - t * t);
    // Four curved tips, batched into one SVG path per colour.
    const d = size.toFixed(2);
    paths[i % 2] +=
      `M${x.toFixed(2)} ${(y - size).toFixed(2)}` +
      `q0 ${d} ${d} ${d} -${d} 0 -${d} ${d} 0 -${d} -${d} -${d} ${d} 0 ${d} -${d}Z`;
  }
  return paths;
}

const points = [
  [6, 30],
  [11, 43],
  [4, 60],
  [7, 82],
  [93, 106],
  [88, 90],
  [96, 74],
  [93, 57]
];
function Constellation() {
  return (
    <g className={s.constellation}>
      <path
        d="M4 20 6 30 11 43 4 60 7 82 3 98 M96 119 93 106 88 90 96 74 93 57 97 38"
        fill="none"
        stroke="currentColor"
        strokeWidth=".38"
        opacity=".64"
      />
      {points.map(([x, y], i) => (
        <g
          key={i}
          transform={`translate(${x} ${y}) scale(${i % 3 === 0 ? 1 : 0.53})`}
        >
          <path
            className={s.star}
            style={{
              animationDelay: `calc(var(--twinkle-delay, 0s) - ${i * 1.73}s)`
            }}
            d="M0 -3.2 Q.35 -.4 2.6 0 Q.35 .4 0 3.2 Q-.35 .4 -2.6 0 Q-.35 -.4 0 -3.2"
            fill="#fff"
          />
        </g>
      ))}
    </g>
  );
}

export function Signature({
  progress,
  infinity
}: {
  progress: number;
  infinity: boolean;
}) {
  if (progress === 0) return null;
  const light = Math.max(0, Math.min(1, (progress - 63) / 36));
  const sweep = Math.max(0, (progress - 66) / 34);
  const trails = infinity && progress > 22 && progress < 84;
  const dust = progress < 80 ? stardust(progress, infinity) : null;
  return (
    <div
      aria-hidden="true"
      className={s.signature}
      style={{ "--light": light } as CSSProperties}
    >
      <svg viewBox="0 0 100 140" preserveAspectRatio="none">
        {dust && (
          <g className={s.dust}>
            <path fill="currentColor" d={dust[0]} />
            <path fill="white" d={dust[1]} />
          </g>
        )}
        {trails && (
          <path
            className={s.trail}
            pathLength="1"
            strokeDasharray=".22 .28"
            strokeDashoffset={1 - (progress - 22) / 62}
            opacity={Math.sin((Math.PI * (progress - 22)) / 62)}
            d="M50 64 C-4 5 -7 119 50 64 S105 123 50 64Z"
            transform="rotate(-17 50 64)"
            fill="none"
            stroke="currentColor"
            strokeWidth=".85"
          />
        )}
        {light > 0 && <Constellation />}
      </svg>
      {sweep > 0 && sweep < 1 && (
        <div
          className={s.sheen}
          style={{
            transform: `translateX(${-100 + sweep * 200}%) skewX(-24deg)`
          }}
        />
      )}
    </div>
  );
}
