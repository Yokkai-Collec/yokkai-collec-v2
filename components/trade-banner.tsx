import { useTranslations } from "next-intl";
import { YokaiCard } from "@/components/yokai-card";
import { AUTH_BINDER_CARDS } from "@/lib/auth/binder-preview-cards";

const sasuke = AUTH_BINDER_CARDS.find(card => card.name === "SASUKE UCHIHA")!;
const naruto = AUTH_BINDER_CARDS.find(card => card.name === "NARUTO UZUMAKI")!;

const paths = {
  exchange: "M3 8h17l-5-5m6 13H4l5 5",
  compose: "M12 5v14M5 12h14",
  received: "M12 3v11m-5-5 5 5 5-5M4 14v4a3 3 0 0 0 3 3h10a3 3 0 0 0 3-3v-4",
  sent: "m21 3-7 18-4-7-7-4 18-7Zm0 0L10 14",
  history: "M3 5v5h5M3 10a9 9 0 1 1 2 8M12 7v5l3 2",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6",
  back: "M20 12H4m7-7-7 7 7 7",
  next: "m9 6 6 6-6 6",
  shield: "m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6z M8 12l3 3 5-6"
};

export function TradeIcon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function TradeBanner() {
  const t = useTranslations("tradeDesign");
  return (
    <header className="yk-trade-banner">
      <div>
        <span>
          <TradeIcon name="shield" />
          {t("secure")}
        </span>
        <h1>{t("title")}</h1>
        <p>{t("intro")}</p>
      </div>
      <div className="yk-trade-art" aria-hidden="true">
        <i />
        <YokaiCard
          {...sasuke}
          className="yk-trade-art-left"
          animated={false}
          imageSizes="98px"
          imageLoading="eager"
        />
        <strong>
          <TradeIcon name="exchange" />
        </strong>
        <YokaiCard
          {...naruto}
          className="yk-trade-art-right"
          animated={false}
          imageSizes="98px"
          imageLoading="eager"
        />
        <i />
      </div>
    </header>
  );
}
