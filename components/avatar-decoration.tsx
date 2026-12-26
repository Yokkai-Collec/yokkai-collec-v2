"use client";

import { useState, type CSSProperties, type ReactNode } from "react";
import type { AvatarFrame } from "@/lib/ui/profile-style";

type Decoration = Exclude<AvatarFrame, "none">;

// Build-time mapping only. Profiles keep their existing Yokkai frame IDs.
function readPresets(): Partial<Record<Decoration, string>> {
  try {
    // An explicit map replaces the defaults. Use {} for fully offline builds.
    const config = process.env.NEXT_PUBLIC_DISCORD_AVATAR_PRESETS;
    if (config === undefined) {
      return { lightning: "a_365eed4178528fe8293c4212e8e2d5cb" };
    }
    const data = JSON.parse(config);
    if (!data || typeof data !== "object" || Array.isArray(data)) return {};
    return Object.fromEntries(
      Object.entries(data).filter(
        ([, id]) => typeof id === "string" && /^a_[0-9a-f]{32}$/.test(id)
      )
    ) as Partial<Record<Decoration, string>>;
  } catch {
    return {};
  }
}

const presets = readPresets();

function PresetDecoration({
  frame,
  preset,
  compact,
  play,
  children
}: {
  frame: Decoration;
  preset: string;
  compact: boolean;
  play: boolean;
  children: ReactNode;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) return children;
  const url = `https://cdn.discordapp.com/avatar-decoration-presets/${preset}.webp?size=${compact ? 96 : 240}`;
  return (
    <picture className="yk-avatar-decoration" data-avatar-decoration={frame}>
      {play && (
        <source
          media="(prefers-reduced-motion: no-preference)"
          srcSet={`${url}&animated=true`}
        />
      )}
      <img
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        crossOrigin="anonymous"
        src={`${url}&animated=false`}
        onError={() => setFailed(true)}
      />
    </picture>
  );
}

// Each portrait references a shared asset. Animated WebP is reserved for
// effects that change shape throughout the loop.
const motion = {
  orbit: "spin",
  crystal: "glitter",
  bloom: "flutter",
  flame: "sequence",
  cat: "twitch",
  royal: "glitter",
  sakura: "petals",
  wings: "wings",
  electric: "spark",
  fox: "twitch",
  roses: "glitter",
  lunar: "sequence",
  inferno: "sequence",
  angel: "sequence",
  snowfall: "sequence",
  darkmoon: "sequence",
  nether: "sequence",
  ink: "sequence",
  scarlet: "sequence",
  noir: "sequence",
  koi: "sequence",
  phoenix: "sequence",
  lightning: "sequence",
  tempest: "sequence",
  aurora: "sequence",
  spirits: "sequence",
  clockwork: "sequence",
  lava: "sequence",
  enchanted: "sequence",
  comets: "sequence",
  frost: "sequence",
  dragon: "sequence",
  ocean: "sequence",
  pixel: "pixel",
  bloodmoon: "sequence",
  shadow: "sequence",
  rage: "rage"
} satisfies Record<Decoration, string>;

function Accents({ frame }: { frame: Decoration }) {
  switch (frame) {
    case "rage":
      return (
        <>
          <path
            className="yk-avatar-rage-mark"
            d="M71 5q0 10-10 10M81 5q0 10 10 10M61 25q10 0 10 10M91 25q-10 0-10 10"
            stroke="#ff161a"
            strokeWidth="3.3"
            strokeLinecap="round"
          />
          <g className="yk-avatar-rage-bubble">
            <path
              d="M26 67Q19 60 10 65C-2 71 4 90 18 88l7-3 9 2-6-7q3-7-2-13Z"
              fill="white"
              stroke="#1e171e"
              strokeWidth="1.6"
            />
            <path d="M11 69l5-2 2 12-2 1Z" fill="#121114" />
            <circle cx="18" cy="82.5" r="1.65" fill="#121114" />
          </g>
        </>
      );
    case "sakura":
      return (
        <path
          className="yk-avatar-motes"
          d="M7 39q6-7 8-2 0 5-8 2Zm65-30q9-2 7 3-5 3-7-3Zm15 39q-4-7 2-7 5 1-2 7ZM38 86q-9-3-7 2 4 3 7-2Z"
          fill="#ffb5ce"
        />
      );
    case "crystal":
    case "royal":
    case "roses":
      return (
        <path
          className="yk-avatar-motes"
          d="m21 16 1.4 4.5L27 22l-4.6 1.5L21 28l-1.4-4.5L15 22l4.6-1.5ZM72 11l1 4 4 1-4 1-1 4-1-4-4-1 4-1ZM90 36l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z"
          fill="white"
        />
      );
    default:
      return null;
  }
}

export function AvatarDecoration({
  frame,
  compact = false,
  play = true
}: {
  frame?: AvatarFrame;
  compact?: boolean;
  play?: boolean;
}) {
  if (!frame || frame === "none" || !Object.hasOwn(motion, frame)) return null;
  const asset = `/assets/profile-frames/${frame === "lunar" ? "singularity" : frame}`;
  if (motion[frame] === "sequence") {
    const local = (
      <span
        className="yk-avatar-decoration"
        data-avatar-decoration={frame}
        data-avatar-motion="sequence"
        aria-hidden="true"
        style={
          {
            "--frame-still": `url(${asset}-still.webp)`,
            "--frame-loop": `url(${asset}${compact ? "-small" : ""}.webp)`
          } as CSSProperties
        }
      />
    );
    const preset = presets[frame];
    return preset ? (
      <PresetDecoration
        key={preset}
        frame={frame}
        preset={preset}
        compact={compact}
        play={play}
      >
        {local}
      </PresetDecoration>
    ) : (
      local
    );
  }
  return (
    <svg
      className="yk-avatar-decoration"
      data-avatar-decoration={frame}
      data-avatar-motion={motion[frame]}
      viewBox="0 0 100 100"
      fill="none"
      aria-hidden="true"
    >
      <image
        className="yk-avatar-decoration-art"
        href={`${asset}.svg`}
        width="100"
        height="100"
      />
      <Accents frame={frame} />
    </svg>
  );
}
