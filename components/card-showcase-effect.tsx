"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { CardShowcaseScene } from "@/lib/ui/card-cosmetics";
import {
  attachChristmasSnow,
  CHRISTMAS_SNOW_POSTER,
  CHRISTMAS_SNOW_VIDEO,
  setChristmasSnowSpeed,
  SNOW_CANVAS_HEIGHT,
  SNOW_CANVAS_WIDTH
} from "@/lib/ui/christmas-snow-video";
import { CardRain } from "@/components/card-rain";
import { LoginFinish } from "@/components/login-finish";
import "@/styles/card-showcase-effect.css";

const ShowcaseAtmosphere = dynamic(() =>
  import("@/components/showcase-atmosphere").then(
    module => module.ShowcaseAtmosphere
  )
);

const frostCorners = ["upper-left", "upper-right"] as const;

const frostFlakes = [
  { x: 14, y: 24, size: 5.4, duration: 14, delay: -4.5 },
  { x: 78, y: 31, size: 7.6, duration: 16, delay: -6 },
  { x: 38, y: 48, size: 3.8, duration: 12, delay: -7.8 },
  { x: 64, y: 59, size: 4.8, duration: 15, delay: -9.8 },
  { x: 22, y: 69, size: 7.2, duration: 17, delay: -12.1 },
  { x: 91, y: 72, size: 4.3, duration: 13, delay: -10.4 },
  { x: 48, y: 19, size: 3.5, duration: 18, delay: -2.4 },
  { x: 7, y: 54, size: 5.7, duration: 16, delay: -8.6 },
  { x: 74, y: 81, size: 5.9, duration: 19, delay: -15.8 }
];

const loveHearts = [
  { x: 9, rest: 22, size: 3.4, delay: -3.4 },
  { x: 68, rest: 31, size: 6.3, delay: -2.3 },
  { x: 22, rest: 57, size: 7.5, delay: -5.6 },
  { x: 83, rest: 65, size: 3.9, delay: -5.1 },
  { x: 48, rest: 77, size: 4.2, delay: -6.2 },
  { x: 36, rest: 14, size: 2.6, delay: -1.9 },
  { x: -7, rest: 48, size: 5.4, delay: -4.4 },
  { x: 72, rest: 52, size: 2.8, delay: -3.1 },
  { x: 29, rest: 36, size: 4.6, delay: -6.8 },
  { x: 58, rest: 71, size: 5.2, delay: -1.1 },
  { x: 3, rest: 74, size: 2.7, delay: -7.8 },
  { x: 54, rest: 43, size: 10.6, delay: -0.6 },
  { x: 13, rest: 68, size: 12.4, delay: -8.4 }
];

const sparkleGlints = [
  { x: 19, y: 20, size: 17, delay: -1.3 },
  { x: 70, y: 15, size: 8, delay: -3.7 },
  { x: 80, y: 34, size: 19, delay: -2.8 },
  { x: 13, y: 47, size: 11, delay: -2.4 },
  { x: 41, y: 40, size: 6.5, delay: -5.3 },
  { x: 63, y: 58, size: 15, delay: -3.9 },
  { x: 24, y: 69, size: 18, delay: -5.75 },
  { x: 85, y: 75, size: 13, delay: -1.9 },
  { x: 44, y: 84, size: 8, delay: -3.3 },
  { x: 37, y: 9, size: 4.5, delay: -2.8 },
  { x: 89, y: 51, size: 4.3, delay: -3.6 },
  { x: 48, y: 64, size: 4.2, delay: -5.1 },
  { x: 9, y: 80, size: 4.7, delay: -2.9 }
];

export type ChristmasEffectMotion = "full" | "grid";

function ChristmasSnowMotion({ mode }: { mode: ChristmasEffectMotion }) {
  const marker = useRef<HTMLSpanElement>(null);
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    const node = marker.current;
    if (!node) return;
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    const update = () =>
      setMoving(visible && !document.hidden && !preference.matches);
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(node);
    preference.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      preference.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  return (
    <span ref={marker} className="yk-card-christmas-motion">
      <span className="yk-card-christmas-snow">
        {moving && mode === "full" && (
          <video
            ref={setChristmasSnowSpeed}
            className="yk-card-christmas-snow-video"
            src={CHRISTMAS_SNOW_VIDEO}
            poster={CHRISTMAS_SNOW_POSTER}
            autoPlay
            loop
            muted
            playsInline
            preload="auto"
          />
        )}
        {moving && mode === "grid" && (
          <canvas
            ref={attachChristmasSnow}
            className="yk-card-christmas-snow-video"
            width={SNOW_CANVAS_WIDTH}
            height={SNOW_CANVAS_HEIGHT}
          />
        )}
      </span>
      {moving && mode === "full" && <span className="yk-card-christmas-star" />}
    </span>
  );
}

export function CardShowcaseEffect({
  scene,
  christmasMotion = "grid"
}: {
  scene: CardShowcaseScene | "christmas" | "comet" | "prism";
  christmasMotion?: ChristmasEffectMotion;
}) {
  if (scene === "comet" || scene === "prism")
    return <LoginFinish effect={scene} />;
  if (scene !== "christmas") return <ShowcaseEffect scene={scene} />;
  return (
    <div
      className="yk-card-showcase-effect"
      data-card-scene="christmas"
      aria-hidden="true"
    >
      <ChristmasSnowMotion mode={christmasMotion} />
    </div>
  );
}

function ShowcaseEffect({ scene }: { scene: CardShowcaseScene }) {
  const layer = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!layer.current) return;
    if (typeof IntersectionObserver === "undefined") {
      const frame = requestAnimationFrame(() => setVisible(true));
      return () => cancelAnimationFrame(frame);
    }
    const observer = new IntersectionObserver(([entry]) => {
      setVisible(entry.isIntersecting);
    });
    observer.observe(layer.current);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={layer}
      className="yk-card-showcase-effect"
      data-card-scene={scene}
      data-frost-moving={scene === "frost" && visible ? "" : undefined}
      data-love-moving={scene === "love" && visible ? "" : undefined}
      data-sparkles-moving={scene === "sparkles" && visible ? "" : undefined}
      aria-hidden="true"
    >
      {scene === "rain" ? (
        <CardRain visible={visible} />
      ) : scene === "love" ? (
        loveHearts.map(({ x, rest, size, delay }) => (
          <span
            className="yk-card-love-particle"
            key={x}
            style={
              {
                "--love-x": `${x}%`,
                "--love-rest": `${rest}%`,
                "--love-size": `${size}cqw`,
                "--love-delay": `${delay}s`
              } as CSSProperties
            }
          >
            <span className="yk-love-heart" />
          </span>
        ))
      ) : scene === "sparkles" ? (
        sparkleGlints.map(({ x, y, size, delay }) => (
          <span
            className="yk-sparkle-flare yk-card-glint"
            key={x}
            style={
              {
                "--glint-x": `${x}%`,
                "--glint-y": `${y}%`,
                "--glint-size": `${size}cqw`,
                "--glint-delay": `${delay}s`
              } as CSSProperties
            }
          />
        ))
      ) : scene === "frost" ? (
        <>
          <span className="yk-card-frost-snow">
            {frostFlakes.map(({ x, y, size, duration, delay }) => (
              <span
                className="yk-card-frost-flake"
                key={x}
                style={
                  {
                    "--flake-x": `${x}%`,
                    "--flake-y": `${y}%`,
                    "--flake-size": `${size}cqw`,
                    "--flake-duration": `${duration}s`,
                    "--flake-delay": `${delay}s`
                  } as CSSProperties
                }
              />
            ))}
          </span>
          <span className="yk-card-frost-edge" />
          {frostCorners.map(corner => (
            <span
              className="yk-card-frost-corner"
              data-corner={corner}
              key={corner}
            />
          ))}
        </>
      ) : visible && scene !== "velvet" ? (
        <ShowcaseAtmosphere
          key={scene}
          scene={scene}
          intensity={
            scene === "vhs" ? undefined : scene === "lightning" ? 75 : 100
          }
          onCard
        />
      ) : null}
    </div>
  );
}
