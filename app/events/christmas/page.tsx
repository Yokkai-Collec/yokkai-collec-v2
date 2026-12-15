import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AccountMenu } from "@/components/account-menu";
import { ChristmasEvent } from "@/components/christmas-event";
import { SiteFooter } from "@/components/site-footer";
import { LeaderboardTopbar } from "@/components/leaderboard-topbar";
import { getCurrentUser } from "@/lib/auth/session";
import cards from "@/data/christmas-cards.json";
import type { Card } from "@/lib/data/cards";
import { christmasContentAvailable } from "@/lib/data/christmas-season";

export async function generateMetadata(): Promise<Metadata> {
  if (!christmasContentAvailable()) return {};
  const t = await getTranslations("christmas");
  return { title: t("title"), description: t("description") };
}

export default async function ChristmasPage({
  searchParams
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  if (!christmasContentAvailable()) notFound();
  if (!(await getCurrentUser())) redirect("/login?next=/events/christmas");
  const { tab } = await searchParams;
  return (
    <div className="flex min-h-dvh flex-col">
      <LeaderboardTopbar view="events" account={<AccountMenu />} />
      <ChristmasEvent
        tab={typeof tab === "string" ? tab : undefined}
        cards={cards as Card[]}
      />
      <SiteFooter />
    </div>
  );
}
