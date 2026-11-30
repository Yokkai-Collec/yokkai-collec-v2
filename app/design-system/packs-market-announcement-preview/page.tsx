import { notFound } from "next/navigation";
import { AmbientGlow } from "@/components/ambient-glow";
import { HomeHero } from "@/components/home-content";
import { PacksMarketAnnouncementPreview } from "@/components/packs-market-announcement";
import { ShopReleaseAnnouncementPreview } from "@/components/shop-release-announcement";
import { Topbar } from "@/components/topbar";

export const metadata = {
  robots: { index: false, follow: false }
};

export default async function Page({
  searchParams
}: {
  searchParams: Promise<{ release?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { release } = await searchParams;
  return (
    <div className="relative isolate flex min-h-dvh w-full flex-col">
      <AmbientGlow variant="home" />
      <Topbar view="home" />
      <main id="main-content" className="yk-home-main">
        <HomeHero />
        {release === "shop" ? (
          <ShopReleaseAnnouncementPreview />
        ) : (
          <PacksMarketAnnouncementPreview />
        )}
      </main>
    </div>
  );
}
