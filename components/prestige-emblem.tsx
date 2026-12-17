import { useId } from "react";
import type { BinderPrestige } from "@/lib/ui/binder-prestige";

const stones = [
  ["#f1f8ff", "#9aaec3", "#445572", "#1a273e"],
  ["#92edff", "#229dff", "#114bd9", "#071b6a"],
  ["#ffbcff", "#c063ff", "#7835d3", "#330877"],
  ["#f7ffff", "#91f5ff", "#6ea6ff", "#6661c9"]
];

export function PrestigeEmblem({ stage }: { stage: BinderPrestige["stage"] }) {
  const id = useId();
  const [light, rim, shade, dark] = stones[stage];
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
          <stop stopColor="white" />
          <stop offset=".29" stopColor={light} />
          <stop offset=".49" stopColor={shade} />
          <stop offset=".72" stopColor="#fff" />
          <stop offset="1" stopColor={rim} />
        </linearGradient>
        <linearGradient id={id + "-gem"} x1="15%" x2="70%" y2="100%">
          <stop stopColor={light} />
          <stop offset=".32" stopColor={rim} />
          <stop offset=".66" stopColor={shade} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
      </defs>
      {stage >= 2 &&
        [false, true].map(mirror => (
          <g
            key={String(mirror)}
            transform={mirror ? "translate(128 0) scale(-1 1)" : undefined}
            fill={metal}
          >
            <path d="M41 39 3 19Q8 39 21 45L40 52ZM41 56 10 44Q18 61 43 66ZM45 69 21 63Q31 77 51 79Z" />
            <path fill="white" d="M3 19 41 39 38 44ZM10 44 41 56 39 59Z" />
            {stage === 3 && (
              <>
                <path d="M41 30 14 5 38 14 49 28ZM26 76 48 81 60 97Q39 92 26 76Z" />
                <path fill={light} d="M14 5 38 14 42 21ZM26 76 48 81 51 86Z" />
              </>
            )}
          </g>
        ))}
      {stage === 3 ? (
        <g>
          <path d="M47 22 40 6 55 14 64 1 73 14 88 6 81 22Z" fill={metal} />
          <path d="M64 5 68 13 64 17 60 13Z" fill="white" />
          <path
            d="M24 46 42 24H86L104 46 64 94Z"
            fill={gem}
            stroke={metal}
            strokeWidth="5"
          />
          <path fill="#fff" d="M24 46 42 24 46 46ZM46 46 64 24 82 46Z" />
          <path fill="#9bbaff" d="M42 24H64L46 46ZM86 24 82 46 64 24Z" />
          <path fill="#dfceff" d="M86 24 104 46H82Z" />
          <path fill="#397ce0" d="M24 46H46L64 94Z" />
          <path fill="#6462d9" d="M82 46H104L64 94Z" />
          <path fill="#bfffff" d="M46 46 64 94V46Z" />
          <path fill="#fff" opacity=".8" d="M24 46H34L64 94ZM82 46H93L64 94Z" />
          <path
            d="M24 46H104M42 24 46 46 64 94 82 46 86 24M46 46 64 24 82 46"
            stroke="white"
            strokeWidth="1.8"
          />
        </g>
      ) : stage === 2 ? (
        <g>
          <path
            d="M64 6 96 39 88 71 64 99 40 71 32 39Z"
            fill={dark}
            stroke={metal}
            strokeWidth="5"
          />
          <path d="M64 12 91 40 84 68 64 92 44 68 37 40Z" fill={gem} />
          <path fill={light} d="M64 12 37 40 53 45ZM84 68 75 45 91 40Z" />
          <path fill={shade} d="M64 12 75 45 91 40ZM37 40 53 45 44 68Z" />
          <path fill={rim} d="M44 68 53 45 64 92ZM75 45 64 92 84 68Z" />
          <path fill={gem} d="M64 12 75 45 64 92 53 45Z" />
          <path
            stroke={light}
            strokeWidth="1.5"
            d="M64 12 75 45 64 92 53 45ZM37 40 53 45H75L91 40"
          />
          <path
            fill="white"
            d="M64 29 68 41 80 45 68 49 64 67 60 49 48 45 60 41Z"
          />
        </g>
      ) : (
        <g>
          <path
            fill={metal}
            d="M64 1 69 7 64 12 59 7ZM64 92 69 97 64 103 59 97Z"
          />
          <path
            d="M47 14H81L98 32V72L81 90H47L30 72V32Z"
            fill={dark}
            stroke={metal}
            strokeWidth="5"
          />
          <path d="M49 19H79L93 34V70L79 85H49L35 70V34Z" fill={gem} />
          <path
            d="M35 34 49 19 53 31 45 40ZM79 19 93 34 83 40 75 31ZM35 70 45 64 53 73 49 85Z"
            fill={light}
          />
          <path
            d="M49 19H79L75 31H53ZM83 40 93 34V70L83 64ZM49 85 53 73H75L79 85Z"
            fill={rim}
          />
          <path
            d="M53 31H75L83 40V64L75 73H53L45 64V40Z"
            fill={gem}
            stroke={light}
            strokeWidth="1.5"
          />
          <path d="M45 64 53 73H75L83 64V40Z" fill={dark} opacity=".42" />
          <path
            fill="white"
            d="M51 23 54 35 65 38 54 41 51 55 48 41 37 38 48 35Z"
          />
        </g>
      )}
    </svg>
  );
}
