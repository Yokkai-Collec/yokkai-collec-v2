"use client";
import { useEffect, useRef, useSyncExternalStore } from "react";

function subscribe(refresh: () => void) {
  const listener = new MutationObserver(refresh);
  listener.observe(document.body, {
    attributes: true,
    attributeFilter: ["data-login-effects"]
  });
  return () => listener.disconnect();
}
const read = () => document.body.dataset.loginEffects ?? "";
const empty = () => "";
export function useLoginFinish() {
  const ids = useSyncExternalStore(subscribe, read, empty).split(" ");
  return ids.filter(id => id === "comet" || id === "prism").join(" ");
}

export function FinishIcon({ item }: { item: string }) {
  return (
    <svg className="login-finish-icon" aria-hidden="true" viewBox="0 0 40 40">
      {item === "comet" ? (
        [-1, 1].map(side => (
          <g
            key={side}
            transform={`translate(20 21) scale(${side} 1)`}
            fill="#56bdfa"
            stroke="#133776"
            strokeWidth="1.2"
          >
            <path d="M0 0Q7 -14 17 -16Q22 -1 5 1Q18 -1 11 11Q2 17 0 0Z" />
            <path d="M0 1L14 -11M0 1L16 -5M0 1L10 8" stroke="#c7ffff" />
          </g>
        ))
      ) : (
        <g stroke="#d4f6ff" strokeWidth="1.3">
          <path d="M3 15L12 6H28L37 15L20 35Z" fill="#9875fa" />
          <path d="M3 15H37L28 6L20 15L12 6Z" fill="#80dff8" />
          <path d="M12 15L20 35L28 15Z" fill="#edb4fd" />
        </g>
      )}
    </svg>
  );
}

export function LoginFinish({ effect }: { effect: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const image =
      canvas.parentElement?.querySelector<HTMLImageElement>(
        ".yk-card-art img:not([data-gif-fallback]), .legacy-sample > img"
      ) ?? null;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const ids = effect.split(" ");
    let frame = 0,
      visible = false,
      disposed = false,
      last = -100;
    let paint: ((time: number) => void) | undefined;
    let engine: typeof import("@/lib/ui/login-finish") | undefined;
    function tick(now: number) {
      if (now - last >= 50) {
        paint?.(now / 1000);
        last = now;
      }
      frame = requestAnimationFrame(tick);
    }
    function resume() {
      cancelAnimationFrame(frame);
      if (!visible || document.hidden || !paint) return;
      if (reduced.matches) paint(0);
      else tick(performance.now());
    }
    function sample() {
      if (disposed || !engine || !visible) return;
      paint = engine.createFinish(
        canvas!,
        image,
        ids.includes("comet"),
        ids.includes("prism")
      );
      resume();
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (!visible) {
        cancelAnimationFrame(frame);
        paint = undefined;
        return;
      }
      if (engine) sample();
      else
        void import("@/lib/ui/login-finish").then(module => {
          engine = module;
          sample();
        });
    });
    observer.observe(canvas);
    image?.addEventListener("load", sample);
    reduced.addEventListener("change", resume);
    document.addEventListener("visibilitychange", resume);
    return () => {
      disposed = true;
      observer.disconnect();
      cancelAnimationFrame(frame);
      image?.removeEventListener("load", sample);
      reduced.removeEventListener("change", resume);
      document.removeEventListener("visibilitychange", resume);
    };
  }, [effect]);
  return (
    <canvas
      ref={ref}
      className="yk-legacy-finish"
      data-effect={effect}
      width={300}
      height={420}
      aria-hidden="true"
    />
  );
}
