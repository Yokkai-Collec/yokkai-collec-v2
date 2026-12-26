import { memo, useId, type CSSProperties } from "react";
import type { Edition } from "@/lib/ui/mystery-v2-rules";
import s from "./stage-effects.module.css";

const shards = [
  [86, 114, 34, 0.72],
  [163, 49, -24, 0.35],
  [52, 235, -14, 0.3],
  [132, 320, -38, 1.14],
  [186, 307, 23, 0.32],
  [547, 87, 28, 0.98],
  [616, 191, 41, 0.44],
  [521, 283, -34, 0.48],
  [582, 332, 26, 0.76],
  [628, 295, 49, 0.29],
  [108, 163, 36, 0.25],
  [474, 38, -38, 0.33]
];

function Crystals() {
  const id = useId();
  return (
    <svg
      className={s.crystals}
      viewBox="0 0 680 400"
      preserveAspectRatio="none"
    >
      <defs>
        <g id={id} strokeLinejoin="round" strokeWidth=".7">
          <path
            d="M-12 -13 1 -33 12 -11 8 18 -1 33 -10 14Z"
            fill="#087797"
            stroke="#90fbff"
          />
          <path d="M-12 -13 1 -33 -2 -9 -10 14Z" fill="#63ebff" />
          <path d="M1 -33 12 -11 -2 -9Z" fill="#e1ffff" />
          <path d="M-2 -9 12 -11 8 18 -1 33Z" fill="#06395c" />
          <path d="M-10 14 -2 -9 -1 33Z" fill="#4dd8ee" />
          <path d="M-2 -9 12 -11 8 18Z" fill="#129cc2" />
          <path
            d="M1 -33 -2 -9 -1 33M-12 -13 -2 -9 12 -11"
            fill="none"
            stroke="#e0fff8"
          />
        </g>
      </defs>
      {shards.map(([x, y, angle, scale], i) => (
        <g
          key={x}
          transform={`translate(${x} ${y}) rotate(${angle}) scale(${scale})`}
        >
          <use href={"#" + id} style={{ animationDelay: -i * 1.72 + "s" }} />
        </g>
      ))}
    </svg>
  );
}

function Lightning() {
  return (
    <svg
      className={s.storm}
      viewBox="0 0 680 400"
      preserveAspectRatio="none"
      fill="none"
      stroke="currentColor"
      strokeLinejoin="round"
    >
      <g>
        <path d="m-20 174 51 -17 -5 5 35 -7 18 2 8 -6 21 3 19 -2 9 -9 14 2 10 -6 25 6 -4 -6 43 20 24 6 80 37" />
        <path d="m660 315 -34 -13 -32 -23 -6 3 -23 -9 -24 7 11 -9 -35 2 -12 -6 -54 8 -43 -21" />
        <path d="m24 344 37 -42 6 1 32 -24 -2 -6 19 -16 21 5 32 -21 19 -2 68 -49" />
        <path d="m633 9 -28 60 -27 13 5 5 -51 34 8 8 -63 30 -32 -2 -46 31" />
      </g>
      <g strokeWidth=".65">
        <path d="m126 152 -7 -12 -27 -7 -13 -22 -19 -5 -18 -19M183 144l-15 -12 3 -7 -20 -6 -24 -22M116 257l-22 -1 -11 -11 -29 -10 -32 3M516 272l19 -15 32 -7 28 -21 34 -7M585 86l19 2 45 -19M542 128l25 -3 32 7 35 -1M97 276l9 18 -13 19 10 26" />
      </g>
    </svg>
  );
}

// Keep decorative layers stable while bids and the clock refresh.
export const StageEffects = memo(function StageEffects({
  edition
}: {
  edition: Edition;
}) {
  return (
    <div className={s.effects} aria-hidden="true">
      <div className={s.nebula} />
      {edition === "premium" && <Crystals />}
      {edition === "legendary" && <Lightning />}
      <div className={s.sparks}>
        {Array.from({ length: 24 }, (_, i) => (
          <i
            key={i}
            style={
              {
                left: ((i * 37.51) % 96) + 2 + "%",
                top: ((i * i * 13.47) % 65) + 32 + "%",
                "--drift": (i % 2 ? 1 : -1) * ((i % 7) + 1) * 4 + "px",
                animationDelay: -i * 0.61 + "s"
              } as CSSProperties
            }
          />
        ))}
      </div>
    </div>
  );
});
