"use client";

import { useEffect, useRef } from "react";

export type LoginBannerId = "nebula" | "ink_sun" | "tokyo_rain";
export function isLoginBanner(value?: string): value is LoginBannerId {
  return value === "nebula" || value === "ink_sun" || value === "tokyo_rain";
}

export function LoginBanner({
  item,
  still = false
}: {
  item: LoginBannerId;
  still?: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || still) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false,
      done = false,
      frame = 0,
      last = -100;
    let paint: ((time: number) => void) | undefined;
    function tick(now: number) {
      if (now - last >= 40) {
        paint?.(now / 1000);
        last = now;
      }
      frame = requestAnimationFrame(tick);
    }
    function update() {
      cancelAnimationFrame(frame);
      if (done || !paint || !visible || document.hidden) return;
      if (motion.matches) paint(0);
      else tick(performance.now());
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    });
    observer.observe(canvas);
    document.addEventListener("visibilitychange", update);
    motion.addEventListener("change", update);
    void import("@/lib/ui/login-banner-motion").then(({ bannerPainter }) => {
      if (done) return;
      const ctx = canvas.getContext("2d");
      if (ctx) {
        paint = bannerPainter(ctx, item);
        update();
      }
    });
    return () => {
      done = true;
      observer.disconnect();
      cancelAnimationFrame(frame);
      document.removeEventListener("visibilitychange", update);
      motion.removeEventListener("change", update);
    };
  }, [item, still]);
  return (
    <span aria-hidden="true" className="yk-login-banner" data-banner={item}>
      {!still && <canvas key={item} ref={ref} width={1200} height={400} />}
    </span>
  );
}
