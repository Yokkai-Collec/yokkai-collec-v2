import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { CommunityPage } from "@/components/community-page";
import { MarketHeading } from "@/components/market-heading";
import MarketRequests from "@/components/market-requests";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("marketRequests");
  return { title: t("title") };
}
export default function Page() {
  return (
    <CommunityPage screen="market">
      <MarketRequests pageHeading={<MarketHeading />} />
    </CommunityPage>
  );
}
