import { useTranslations } from "next-intl";
import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import {
  GuideArt,
  GuideNavigation,
  type Guide
} from "@/components/collector-guide";
import { SiteFooter } from "@/components/site-footer";

export function PublicInfoPage({
  eyebrow,
  title,
  intro,
  children,
  discordEnabled,
  guide,
  tone
}: {
  eyebrow: string;
  title: string;
  intro: string;
  children: ReactNode;
  discordEnabled: boolean;
  guide?: Guide;
  tone?: "navy";
}) {
  const tPr5 = useTranslations("premiumUi");
  return (
    <div className="yk-info-page" data-tone={tone} data-guide={guide}>
      <header className="yk-info-header">
        <Link
          href="/"
          className="yk-info-brand"
          aria-label={tPr5("yokkaiCollecHome2")}
        >
          <Image
            src="/assets/brand-logo-ice-retro.png"
            alt=""
            width={1672}
            height={941}
            sizes="112px"
            priority
          />
        </Link>
        {guide && <GuideNavigation active={guide} />}
        <Link href="/boosters" className="yk-info-play-link">
          {tPr5("playYokkai")}
        </Link>
      </header>
      <main id="main-content" className="yk-info-main">
        <div className="yk-info-heading">
          {guide && <GuideArt guide={guide} />}
          <p className="eyebrow">{eyebrow}</p>
          <h1>{title}</h1>
          <p>{intro}</p>
        </div>
        {children}
      </main>
      <SiteFooter discordEnabled={discordEnabled} />
    </div>
  );
}

export function InfoSection({
  number,
  title,
  children
}: {
  number: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="yk-info-section">
      <span>{number}</span>
      <div>
        <h2>{title}</h2>
        {children}
      </div>
    </section>
  );
}
