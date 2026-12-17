import { useId } from "react";
import type { BinderPrestige } from "@/lib/ui/binder-prestige";

const metals = [
  ["#f1f8ff", "#9aaec3", "#445572", "#1a273e", "#d9eaff"],
  ["#ffffff", "#a9eaff", "#427ebd", "#153376", "#3ccaff"],
  ["#fffaff", "#e7bbff", "#9660dc", "#461988", "#c674ff"],
  ["#ffffdb", "#ffe394", "#db8423", "#842606", "#ff8c17"]
];

export function PrestigeEmblem({ stage }: { stage: BinderPrestige["stage"] }) {
  const id = useId();
  const [light, rim, shade, dark, fire] = metals[stage];
  const metal = `url(#${id}-metal)`;
  const gem = `url(#${id}-gem)`;
  return (
    <svg
      className="yk-prestige-crest"
      data-rank={stage}
      aria-hidden="true"
      viewBox="0 0 128 104"
      width="64"
      height="52"
      fill="none"
    >
      <defs>
        <linearGradient id={id + "-metal"} x1="20%" y1="0%" x2="65%" y2="100%">
          <stop stopColor={light} />
          <stop offset=".34" stopColor={rim} />
          <stop offset=".56" stopColor={shade} />
          <stop offset=".77" stopColor={light} />
          <stop offset="1" stopColor={shade} />
        </linearGradient>
        <radialGradient id={id + "-gem"} cy=".42" r=".65">
          <stop stopColor="white" />
          <stop offset=".32" stopColor={fire} />
          <stop offset=".8" stopColor={dark} />
          <stop offset="1" stopColor={shade} />
        </radialGradient>
      </defs>
      {stage === 3 && (
        <g fill={metal}>
          <path d="M43 26 36 6l17 11L64 1l11 16L92 6l-7 20-21-9Z" />
          <path d="m64 5 4 7-4 3-4-3Z" fill={light} />
        </g>
      )}
      {[false, true].map(mirror => (
        <g
          key={String(mirror)}
          transform={mirror ? "translate(128 0) scale(-1 1)" : undefined}
        >
          {stage >= 2 && (
            <g fill={metal}>
              <path d="M38 40 4 20Q8 38 18 42l20 8Z" />
              <path d="M4 20 38 40 37 44 14 32Z" fill={light} />
              <path d="M36 53 11 43Q17 56 26 59l13 3Z" />
              <path d="M40 65 21 60Q27 72 46 73Z" />
            </g>
          )}
          {stage === 3 && (
            <g fill={metal}>
              <path d="M34 34 8 9l24 10 8 12Z" />
              <path d="m8 9 24 10 3 6Z" fill={light} />
              <path d="M21 71q13 3 17 10-10 0-17-10m12 13q10-2 17 4-9 4-17-4m13 8q7-4 13 1-4 5-13-1Z" />
              <path d="M27 74Q42 85 60 91" stroke={rim} strokeWidth="1.5" />
            </g>
          )}
          <path d="M64 99 30 55l5-22 8 6-5 15Z" fill={metal} />
          <path d="m31 55 5-21 2 20 26 45Z" fill={rim} opacity=".7" />
        </g>
      ))}
      <path
        d="M64 18 92 42 88 64 64 93 40 64 36 42Z"
        fill="#121225"
        stroke={dark}
        strokeWidth="2"
      />
      <path d="M64 16 93 41 88 64 64 94 40 64 35 41Z" fill={metal} />
      <path d="M64 22 86 43 83 62 64 86 45 62 42 43Z" fill={dark} />
      <path d="M64 26 84 46 80 61 64 81 48 61 44 46Z" fill={gem} />
      <path d="M64 16 35 41l7 2 22-21 22 21 7-2Z" fill={light} />
      <path d="m64 26 20 20-14-1Zm0 55L48 61l10-4Z" fill={rim} opacity=".52" />
      <path d="m64 25 6 19 18 7-18 6-6 23-6-23-18-6 18-7Z" fill={light} />
      <path d="M64 25v26H40l18-7Zm0 55V51h24l-18 6Z" fill={rim} />
      <path d="m64 37 3 11 9 3-9 3-3 12-3-12-9-3 9-3Z" fill="#fff" />
      {stage > 0 && <path d="m64 2 4 7-4 4-4-4Z" fill={light} />}
    </svg>
  );
}
