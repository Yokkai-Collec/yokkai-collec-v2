import type { CSSProperties } from "react";

const paths = {
  flame:
    "M12 22a8 8 0 0 0 8-8c0-3-1-5-3-7 0 2-1 3-2 3 0-4-2-7-6-9 2 6-5 8-5 13a8 8 0 0 0 8 8Zm0 0a3.5 3.5 0 0 1-3.5-3.5c0-2 2.5-3.5 3-6 2 1.5 4 4 4 6A3.5 3.5 0 0 1 12 22Z",
  bolt: "M14 2 4 14h7l-1 8 10-13h-7z",
  diamond: "M2 9l5-6h10l5 6-10 12L2 9Zm0 0h20M12 3 8 9l4 12 4-12-4-6Z",
  chat: "M21 11.5a9.5 9.5 0 0 1-9.5 9.5H3l1.5-4A9.5 9.5 0 1 1 21 11.5ZM8 10h7m-7 4h4",
  gavel: "M14 5l5 5m-8-3 6 6m-8-4 6 6M2 21l10-10M9 5l5-4 8 8-4 5ZM11 21h11",
  clock: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 6v6l4 2",
  group:
    "M2 20v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm4-4a4 4 0 0 1 0 8m1 3c3 1 4 3 4 6",
  spark:
    "M10 3c.9 6.7 2.3 8.1 9 9-6.7.9-8.1 2.3-9 9-.9-6.7-2.3-8.1-9-9 6.7-.9 8.1-2.3 9-9ZM19 1v6m-3-3h6m-2 13v4m-2-2h4",
  crown: "M3 6l5 5 4-8 4 8 5-5-2 11H5ZM6 21h12",
  tune: "M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Zm7 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z",
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 16v-5m0-4v.4",
  down: "M6 9l6 6 6-6",
  right: "M9 5l7 7-7 7",
  close: "M6 6l12 12M6 18 18 6",
  lock: "M7 10V7a5 5 0 1 1 10 0v3M5 10h14v11H5ZM12 14v3",
  check: "M4 13l5 5L20 6",
  minus: "M5 12h14",
  plus: "M5 12h14M12 5v14",
  layers: "M2 8l10-5 10 5-10 5ZM2 12l10 5 10-5M2 16l10 5 10-5",
  book: "M12 6v15M2 4q6-1 10 2 4-3 10-2v15q-6-1-10 2-4-3-10-2Z",
  history: "M3 11a9 9 0 1 1 2 7M3 4v7h6m3-4v6l3 2",
  cards: "M4 16 2 5l10-2 1 3M8 7l12 1-1 14-12-1ZM6 19l-2 .4L4 16",
  arrow: "M3 12h17m-7-7 7 7-7 7",
  reset: "M4 10a8.5 8.5 0 1 1 1 7M4 4v6h6",
  fast: "M2 5l9 7-9 7Zm10 0 9 7-9 7Z",
  gift: "M3 8h18v5H3zM5 13v8h14v-8M12 8v13M12 8C1 8 6-3 12 8c6-11 11 0 0 0"
};
export function Icon({
  name,
  size = 18
}: {
  name: keyof typeof paths;
  size?: number;
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
export function Orbit() {
  return (
    <div className="mv-orbit" aria-hidden="true">
      <svg viewBox="0 0 500 500" fill="none" stroke="currentColor">
        {[172, 179, 210, 217].map((r, i) => (
          <circle
            cx="250"
            cy="250"
            r={r}
            opacity={i === 2 ? 0.55 : 0.23}
            strokeDasharray={i === 1 ? "1 6" : undefined}
            key={r}
          />
        ))}
        {Array.from({ length: 48 }, (_, i) => (
          <path
            key={i}
            transform={"rotate(" + i * 7.5 + " 250 250)"}
            opacity={i % 4 ? 0.4 : 0.9}
            d={i % 4 ? "M250 40v5" : "M250 30l4 10-4 10-4-10Z"}
          />
        ))}
        {[30, 90, 150, 210, 270, 330].map(a => (
          <path
            key={a}
            transform={"rotate(" + a + " 250 250)"}
            d="M250 22Q250 40 263 40Q250 40 250 58Q250 40 237 40Q250 40 250 22"
            fill="currentColor"
          />
        ))}
      </svg>
      {Array.from({ length: 54 }, (_, i) => (
        <i
          key={i}
          style={
            {
              left: ((i * 37.67) % 100) + "%",
              top: ((i * i * 13.47) % 100) + "%",
              animationDelay: -(i % 11) * 0.4 + "s",
              "--size": ((i % 4) + 1) * 0.7 + "px"
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
