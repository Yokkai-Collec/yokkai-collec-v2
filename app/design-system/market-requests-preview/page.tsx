import { Topbar } from "@/components/topbar";
import { MarketHeading } from "@/components/market-heading";
import MarketRequests, { CardRequests } from "@/components/market-requests";

export default function Page() {
  return (
    <>
      <Topbar
        view="market"
        name="RequestPreview"
        karas={12000}
        notifications={[]}
      />
      <main className="yk-card-browse-page mx-auto px-6 py-10">
        <MarketRequests pageHeading={<MarketHeading />} />
        <CardRequests
          card={{
            id: "card-christmas",
            name: "Hisoka (Christmas)",
            rarity: "SSR",
            category: "Anime",
            image: "/images/card-placeholder.svg"
          }}
        />
      </main>
    </>
  );
}
