import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";

const icons = {
  info: "M12 3 2 8l10 5 10-5-10-5ZM2 12l10 5 10-5M2 16l10 5 10-5",
  rules:
    "M12 2 3.5 5.5V11c0 5 3.8 9 8.5 11 4.7-2 8.5-6 8.5-11V5.5L12 2ZM8 12l2.5 2.5L16 9",
  rarities: "M3 9 7 4h10l4 5-9 12L3 9Zm0 0h18M10 4 8 9l4 12 4-12-2-5",
  social:
    "M8 17H5a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-6l-5 4v-4ZM7 8h10M7 12h6",
  binder:
    "M6 3h12a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm3 0v18M4 8h2m-2 8h2m7-8h4",
  trade: "M3 7h17l-4-4M21 17H4l4 4",
  flag: "M5 22V4m0 0c5-5 9 4 15 0v10c-6 4-10-5-15 0",
  trophy:
    "M6 3h12v6a6 6 0 0 1-12 0V3Zm0 2H2v2a5 5 0 0 0 5 5m11-7h4v2a5 5 0 0 1-5 5m-5 3v6m-5 0h10",
  sparkle:
    "M10 3c1 6 2 8 8 9-6 1-7 3-8 9-1-6-2-8-8-9 6-1 7-3 8-9Zm9-1v6m-3-3h6m-3 12v4m-2-2h4",
  profile: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21a8 6 0 0 1 16 0H4Z",
  event:
    "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18m-12 5 2 2 4-4"
};

export type Guide = "info" | "rarities" | "rules";
type IconName = keyof typeof icons;

function GuideIcon({ name }: { name: IconName }) {
  return (
    <svg
      className="yk-guide-icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={icons[name]} />
    </svg>
  );
}

export function GuideNavigation({ active }: { active: Guide }) {
  const t = useTranslations("siteFooter");
  return (
    <nav className="yk-guide-nav" aria-label={t("aboutYokkai")}>
      {(["info", "rarities", "rules"] as const).map(item => (
        <Link
          key={item}
          href={`/${item}`}
          aria-current={item === active ? "page" : undefined}
        >
          <GuideIcon name={item} />
          {t(item)}
        </Link>
      ))}
    </nav>
  );
}

const art = {
  info: ["landing/levi.webp", "landing/gojou.webp", "landing/luffy.webp"],
  rarities: ["chrome-regular-booster-v1.png", "chrome-decision-booster-v1.png"],
  rules: ["card-backs/astral-atlas.webp", "card-backs/obsidian-seal.webp"]
};

export function GuideArt({ guide }: { guide: Guide }) {
  return (
    <div className="yk-guide-art" aria-hidden="true">
      {art[guide].map(file => (
        <div key={file}>
          <Image src={`/assets/${file}`} alt="" fill sizes="160px" priority />
        </div>
      ))}
      {guide === "rules" && (
        <span>
          <GuideIcon name="rules" />
        </span>
      )}
    </div>
  );
}

export function GuideHeading({
  icon,
  children
}: {
  icon: IconName;
  children: ReactNode;
}) {
  return (
    <h2>
      <GuideIcon name={icon} />
      {children}
    </h2>
  );
}

export function GuideLink({
  href,
  children
}: {
  href: string;
  children: ReactNode;
}) {
  return (
    <Link className="yk-guide-link" href={href}>
      {children}
      <span aria-hidden="true">↗</span>
    </Link>
  );
}
