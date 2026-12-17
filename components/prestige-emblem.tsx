import { useId } from "react";
import type { BinderPrestige } from "@/lib/ui/binder-prestige";

const metals = [
  ["#cdd7e6", "#7d8ba2", "#49586f", "#1a273e", "#8d9cb3"],
  ["#ffffff", "#dce6f6", "#78879e", "#283247", "#a9bada"],
  ["#ffffde", "#ffe394", "#dc8a20", "#813608", "#ffae25"],
  ["#ffffff", "#a4f6ff", "#6687ed", "#172b78", "#75dcff"]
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
      strokeLinejoin="round"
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
      {stage === 3 ? (
        <DiamondCrest metal={metal} gem={gem} />
      ) : (
        <>
          {stage === 2 ? (
            <>
              {[false, true].map(mirror => (
                <g
                  key={String(mirror)}
                  fill={metal}
                  transform={
                    mirror ? "translate(128 0) scale(-1 1)" : undefined
                  }
                >
                  <path d="M38 40 4 20Q8 38 18 42l20 8Z" />
                  <path d="M4 20 38 40 37 44 14 32Z" fill={light} />
                  <path d="M36 53 11 43Q17 56 26 59l13 3Z" />
                  <path d="M40 65 21 60Q27 72 46 73Z" />
                  <path d="M64 99 30 55l5-22 8 6-5 15Z" />
                </g>
              ))}
              <path d="M64 2 69 9 64 14 59 9Z" fill={light} />
              <path d="M64 16 93 41 88 64 64 94 40 64 35 41Z" fill={metal} />
              <path d="M64 22 86 43 83 62 64 86 45 62 42 43Z" fill={dark} />
              <path d="M64 26 84 46 80 61 64 81 48 61 44 46Z" fill={gem} />
              <path d="M64 16 35 41l7 2 22-21 22 21 7-2Z" fill={light} />
            </>
          ) : (
            <g>
              <path
                d="M64 6 102 20 97 61 86 80 64 98 42 80 31 61 26 20Z"
                fill={metal}
              />
              <path d="M64 6 26 20 35 26 64 15 93 26 102 20Z" fill={light} />
              <path
                d="M64 15 93 26 89 59 80 74 64 87 48 74 39 59 35 26Z"
                fill={dark}
              />
              <path
                d="M64 20 88 29 85 57 77 70 64 81 51 70 43 57 40 29Z"
                fill={gem}
              />
              <path
                d="M64 20 40 29 43 57 64 81ZM64 98 86 80 97 61 80 74Z"
                fill={shade}
                opacity=".68"
              />
              <path d="M32 65 48 79 64 98 42 80Z" fill={light} />
            </g>
          )}
          <path d="m64 25 6 19 18 7-18 6-6 23-6-23-18-6 18-7Z" fill={light} />
          <path d="M64 25v26H40l18-7Zm0 55V51h24l-18 6Z" fill={rim} />
          <path d="m64 37 3 11 9 3-9 3-3 12-3-12-9-3 9-3Z" fill={light} />
        </>
      )}
    </svg>
  );
}

function DiamondCrest({ metal, gem }: { metal: string; gem: string }) {
  return (
    <>
      {[false, true].map(mirror => (
        <g
          key={String(mirror)}
          transform={mirror ? "translate(128 0) scale(-1 1)" : undefined}
          fill={metal}
        >
          <path d="M37 24 11 6 21 29 31 35ZM27 37 1 21 10 43 32 52ZM30 56 8 48 21 64 42 71ZM43 77 22 69 40 86 57 92Z" />
          <path
            d="M11 6 30 26 37 24ZM1 21 15 39 27 37ZM8 48 26 60 30 56Z"
            fill="#ecffff"
          />
          <path d="M32 55 64 89V102L46 88Z" />
        </g>
      ))}
      <path d="M33 8 52 17 64 1 76 17 95 8 87 25H41Z" fill={metal} />
      <path d="M64 1 69 15 64 21 59 15Z" fill="white" />
      <path
        d="M22 48 39 25H89L106 48 64 95Z"
        fill="#18275a"
        stroke={metal}
        strokeWidth="3"
      />
      <path
        d="M28 48 42 30H86L100 48 64 87Z"
        fill={gem}
        stroke="white"
        strokeWidth="2"
      />
      <path fill="#9eaaff" d="M42 30H64L48 48ZM86 30 100 48H80Z" />
      <path fill="#fff" d="M28 48 42 30 48 48ZM48 48 64 30 80 48Z" />
      <path fill="#6ae6ff" d="M64 30H86L80 48Z" />
      <path fill="#2a78dc" d="M28 48H48L64 87Z" />
      <path fill="#5847c7" d="M80 48H100L64 87Z" />
      <path fill="#acffff" d="M48 48 64 87V48Z" />
      <path fill="#eddbff" d="M80 48H90L64 87Z" />
      <path fill="#fff" opacity=".8" d="M28 48H36L64 87ZM64 48V87L72 48Z" />
      <path
        d="M28 48H100M42 30 48 48 64 87 80 48 86 30M48 48 64 30 80 48"
        stroke="#f6ffff"
        strokeWidth="1.6"
      />
      <path
        fill="white"
        d="M42 16 45 29 58 31 45 34 42 47 39 34 26 31 39 29Z"
      />
    </>
  );
}
