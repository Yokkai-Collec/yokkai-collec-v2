import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { AccountMenu } from "@/components/account-menu";
import { ChristmasEvent } from "@/components/christmas-event";
import { SiteFooter } from "@/components/site-footer";
import { Topbar } from "@/components/topbar";
import { getCurrentUser } from "@/lib/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("christmas");
  return { title: t("title"), description: t("description") };
}

export default async function ChristmasPage({
  searchParams
}: {
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  if (process.env.NEXT_PUBLIC_CHRISTMAS_PREVIEW !== "true") notFound();
  if (!(await getCurrentUser())) redirect("/login?next=/events/christmas");
  const { tab } = await searchParams;
  return (
    <div className="flex min-h-dvh flex-col">
      <Topbar view="events" account={<AccountMenu />} />
      <ChristmasEvent tab={typeof tab === "string" ? tab : undefined} />
      <SiteFooter />
    </div>
  );
}
