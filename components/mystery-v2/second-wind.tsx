import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { MysteryCardBack } from "@/components/event-scene";
import s from "./second-wind.module.css";

const bolts = [
  "M260 160 219 147 220 140 194 138 150 106 156 118 92 100 68 111 1 77",
  "M260 160 244 117 235 115 207 72 211 84 190 58 154 43 135 0",
  "M260 160 291 125 288 121 311 111 359 63 356 76 386 42 435 17 450 0",
  "M260 160 297 162 310 148 368 154 354 145 409 132 435 141 490 99 520 105",
  "M260 160 282 187 299 190 319 218 317 209 358 241 384 246 399 268 480 320",
  "M260 160 251 197 240 203 237 236 228 219 187 275 168 280 146 320",
  "M260 160 227 173 213 169 184 197 152 202 156 193 110 221 76 226 0 270"
];

export function SecondWind({
  from,
  children
}: {
  from: "R" | "SR";
  children: ReactNode;
}) {
  const t = useTranslations("mysteryV2");
  return (
    <>
      <div className={s.intro} aria-hidden="true">
        <div className={s.back}>
          <MysteryCardBack />
          <b data-rarity={from}>{from}</b>
        </div>
        <svg
          className={s.bolts}
          viewBox="0 0 520 320"
          preserveAspectRatio="none"
          fill="none"
          stroke="currentColor"
          strokeLinejoin="round"
        >
          {bolts.map(d => (
            <path key={d} d={d} pathLength={1} />
          ))}
        </svg>
        <strong className={s.title}>{t("secondWind")}</strong>
      </div>
      {/* Keep the real result mounted to preload both options and reserve their space. */}
      <div className={s.prize}>{children}</div>
    </>
  );
}
