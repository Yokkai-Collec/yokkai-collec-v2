"use client";

import { useId } from "react";
import "@/styles/login-frames.css";

// Each frame keeps its reward id, regardless of which sheet supplies the art.
// Coordinates: opening center, horizontal and vertical radii, then crop bounds.
const sheets = {
  ink: [2116, 743],
  light: [2116, 743],
  steel: [2115, 743]
} as const;
const atlas = {
  ink: {
    30: ["ink", 346, 319, 233, 230, 0, 0, 660, 650],
    180: ["ink", 1037, 326, 254, 243, 675, 0, 1370, 650],
    365: ["ink", 1745, 350, 258, 240, 1395, 0, 2116, 650]
  },
  light: {
    30: ["light", 357, 324, 244, 234, 0, 0, 675, 636],
    180: ["light", 1021, 320, 254, 236, 682, 0, 1355, 636],
    365: "aurora"
  },
  steel: {
    30: "silver-blades",
    180: ["steel", 1036, 323, 228, 218, 698, 0, 1362, 630],
    365: ["steel", 1733, 328, 224, 222, 1368, 0, 2115, 662]
  }
} as const;
export const styles = ["ink", "light", "steel"] as const;
// The suffix is the original artwork tier. Unlock days come from login_day_gifts.
export type FrameDay = 30 | 180 | 365;
export type FrameStyle = (typeof styles)[number];

export function equippedFrame(worn: string[] = []) {
  for (const day of [30, 180, 365] as const) {
    const style = styles.find(s => worn.includes(s + day));
    if (style) return { day, style };
  }
}
export type Props = {
  day: FrameDay;
  style: FrameStyle;
  still?: boolean;
};

export function LoginFrame({ day, style, still }: Props) {
  const motion = !still && day !== 30;
  return (
    <span
      className="yk-login-frame"
      data-frame={style + day}
      data-motion={motion}
      data-theme={style}
      aria-hidden="true"
    >
      <span className="yk-frame-orbit">
        <FrameSprite day={day} style={style} />
        {style === "ink" && day !== 30 && <InkDetail day={day} />}
      </span>
      {motion && style === "steel" && day === 365 && <EclipseGlints />}
    </span>
  );
}

// Keep the black plumage opaque. The sheet's usual black-to-alpha filter
// would erase most of the bird when it is only a few pixels across.
function InkDetail({ day }: { day: 180 | 365 }) {
  const clip = useId();
  const moon = day === 365;
  return (
    <svg
      className="yk-ink-detail"
      viewBox={moon ? "1424 10 270 250" : "1091 8 264 257"}
      focusable="false"
    >
      <defs>
        <clipPath id={clip}>
          {moon ? (
            <>
              <ellipse cx="1550" cy="137" rx="119" ry="111" />
              <path d="M1553 108 L1628 22 1615 48 1656 15 1636 48 1682 20 1641 69 1672 55 1604 112Z" />
            </>
          ) : (
            <path
              d="M1096 162 Q1116 131 1156 136 L1140 104 1136 23 1155 56 1150 13 1168 52 1168 27 1183 59 1184 43 1200 89
                 Q1250 60 1270 22 L1257 52 1296 14 1276 56 1310 24 1287 65 1313 47 1289 83 1312 70 1285 101 1299 97 1260 143 1248 165
                 Q1313 185 1346 254 L1293 214 1313 248 1224 193 1175 182 Q1118 151 1096 162Z"
            />
          )}
        </clipPath>
      </defs>
      <image
        href="/assets/legacy/frames-ink.png"
        width={sheets.ink[0]}
        height={sheets.ink[1]}
        clipPath={"url(#" + clip + ")"}
      />
    </svg>
  );
}

// Separate crops keep the wings legible even on a 30px chat portrait.
const wingCrops = {
  30: ["126 447 82 86"],
  180: ["1152 384 167 133", "758 117 72 77"]
};

function spriteMatrix(style: FrameStyle, day: FrameDay) {
  if (style === "ink" && day === 30)
    return "3.6 0 0 0 0  0 1.5 0 0 -.09  0 0 1.25 0 -.08  6 3 2 0 -.05";
  if (style === "ink")
    return "1.85 0 0 0 0  0 1.28 0 0 0  0 0 1.15 0 0  6 3 2 0 -0.05";
  if (style === "light")
    return "1.06 0 0 0 -.02  0 1.28 0 0 0  0 0 1.65 0 0  2 2 3 0 -.065";
  if (day !== 365)
    return "1.9 0 0 0 0  0 2.03 0 0 0  0 0 2.28 0 0  3 3 3 0 -.06";
  return "1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  2 2 2 0 -0.035";
}

function FrameSprite({ day, style }: Props) {
  const art = atlas[style][day];
  const maskId = useId();
  if (art === "silver-blades") {
    return <span className="yk-frame-print yk-silver-blades" />;
  }
  if (art === "aurora") {
    return (
      <span className="yk-aurora">
        <span className="yk-frame-print" />
        <span className="yk-north-star" />
      </span>
    );
  }
  const [sheet, x, y, rx, ry, left, top, right, bottom] = art;
  const [sheetWidth, sheetHeight] = sheets[sheet];
  const w = right - left,
    h = bottom - top;
  return (
    <>
      {/* Key the black sprite matte out before compositing onto light photos or banners. */}
      <svg width="0" height="0" className="absolute" aria-hidden="true">
        <defs>
          <filter id={maskId} colorInterpolationFilters="sRGB">
            <feColorMatrix type="matrix" values={spriteMatrix(style, day)} />
          </filter>
        </defs>
      </svg>
      <span className="yk-frame-sprite">
        <span
          className="yk-frame-print"
          style={{
            filter: "url(#" + maskId + ")",
            left: 50 + ((left - x) * 50) / rx + "%",
            top: 50 + ((top - y) * 50) / ry + "%",
            width: (w * 50) / rx + "%",
            height: (h * 50) / ry + "%",
            backgroundImage: "url(/assets/legacy/frames-" + sheet + ".png)",
            backgroundSize:
              (sheetWidth * 100) / w + "% " + (sheetHeight * 100) / h + "%",
            backgroundPosition:
              (left * 100) / (sheetWidth - w) +
              "% " +
              (top * 100) / (sheetHeight - h) +
              "%"
          }}
        />
      </span>
      {sheet === "light" &&
        day !== 365 &&
        wingCrops[day].map((crop, index) => (
          <svg
            key={crop}
            className={index === 0 ? "yk-wing-main" : "yk-wing-small"}
            viewBox={crop}
            focusable="false"
            style={{ filter: "url(#" + maskId + ")" }}
          >
            <image
              href="/assets/legacy/frames-light.png"
              width={sheetWidth}
              height={sheetHeight}
            />
          </svg>
        ))}
    </>
  );
}

// Preserve the original orbit of White Eclipse independently of the portrait.
function EclipseGlints() {
  const count = 12;
  return (
    <span className="yk-frame-fx">
      {Array.from({ length: count }, (_, i) => {
        const angle = (i * 360) / count;
        return (
          <span key={i} style={{ transform: "rotate(" + angle + "deg)" }}>
            <i
              style={{
                transform: "rotate(" + -angle + "deg)",
                top: -(i % 3) * 3 + "%"
              }}
            >
              <b
                style={{
                  animationDelay: -i * 1.17 + "s",
                  animationDuration: 2.3 + (i % 5) * 0.43 + "s"
                }}
              />
            </i>
          </span>
        );
      })}
    </span>
  );
}
