import { notFound } from "next/navigation";
import { getLocale } from "next-intl/server";
import { MasterPalettes } from "./gallery";
import catalogue from "../prestige/catalogue.json";
import fr from "./fr.json";
import en from "./en.json";

export const metadata = {
  title: "Master 13 · Yokkai",
  robots: { index: false, follow: false }
};

export default async function Master13({
  searchParams
}: {
  searchParams: Promise<{ lang?: string; view?: string }>;
}) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { lang, view } = await searchParams;
  const locale = (lang ?? (await getLocale())) === "en" ? "en" : "fr";
  const cards =
    view === "all"
      ? undefined
      : catalogue.filter(card =>
          [
            "GAARA",
            "KONAN",
            "ACE PORTGAS",
            "HANCOCK BOA",
            "NARUTO UZUMAKI",
            "ITACHI UCHIHA",
            "MONKEY D. LUFFY",
            "NICO ROBIN"
          ].includes(card.name)
        );
  return (
    <MasterPalettes
      key={view}
      initialCollection={view === "collection"}
      labels={locale === "en" ? en : fr}
      cards={cards}
      locale={locale}
    />
  );
}
