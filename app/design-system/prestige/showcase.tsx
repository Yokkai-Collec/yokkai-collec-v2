"use client";
import { useState } from "react";
import { YokaiCard } from "@/components/yokai-card";
import { PrestigeEmblem } from "@/components/prestige-emblem";
import catalogue from "./catalogue.json";
import css from "./showcase.module.css";

const favorites = {
  "One Piece": ["MONKEY D. LUFFY", "ACE PORTGAS"],
  Naruto: ["ITACHI UCHIHA", "PAIN"],
  KPOP: ["JENNIE", "IU"]
};
type License = keyof typeof favorites;
function Pair({ license, rarity }: { license: License; rarity: "LR" | "SSR" }) {
  const cards = catalogue.filter(
    c => c.anime === license && c.rarity === rarity
  );
  const [idx, choose] = useState(
    Math.max(
      0,
      cards.findIndex(
        c => c.name === favorites[license][rarity === "LR" ? 0 : 1]
      )
    )
  );
  const card = cards[idx];
  return (
    <section className={css.pair}>
      <div className={css.pick}>
        <button
          aria-label={rarity + " précédente"}
          onClick={() => choose((idx + cards.length - 1) % cards.length)}
        >
          ‹
        </button>
        <div>
          <b style={{ color: rarity === "LR" ? "#ffdb7c" : "#ff8cbf" }}>
            {rarity}
          </b>
          <select
            aria-label={"Carte " + rarity}
            value={idx}
            onChange={e => choose(Number(e.target.value))}
          >
            {cards.map((c, i) => (
              <option key={c.id} value={i}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <button
          aria-label={rarity + " suivante"}
          onClick={() => choose((idx + 1) % cards.length)}
        >
          ›
        </button>
      </div>
      <div className={css.grid}>
        {[false, true].map(diamond => (
          <figure key={String(diamond)}>
            <YokaiCard
              {...card}
              rarity={rarity}
              imageLoading="eager"
              prestige
              prestigeStage={3}
              animated
              isEvolved
              masterCard={
                diamond ? { cardId: card.id, frame: "solstice" } : undefined
              }
            />
            <figcaption className={diamond ? css.ice : css.violet}>
              <PrestigeEmblem stage={diamond ? 3 : 1} />
              {diamond ? "Diamant" : "Prestige"}
            </figcaption>
          </figure>
        ))}
      </div>
    </section>
  );
}
export default function Showcase() {
  const [license, setLicense] = useState<License>("One Piece");
  return (
    <main className={css.page}>
      <header>
        <span>YOKKAI　/　APERÇU LOCAL</span>
        <h1>
          Prestige &amp; <em>Diamant</em>
        </h1>
      </header>
      <nav aria-label="Classeur">
        {(Object.keys(favorites) as License[]).map(l => (
          <button
            key={l}
            aria-pressed={l === license}
            onClick={() => setLicense(l)}
          >
            {l}
          </button>
        ))}
      </nav>
      <div className={css.gallery} key={license}>
        <Pair rarity="LR" license={license} />
        <Pair rarity="SSR" license={license} />
      </div>
      <footer>
        Catalogue Yokkai · {catalogue.filter(c => c.anime === license).length}{" "}
        cartes LR et SSR · Effets Infinity et Prestige Master simulés
      </footer>
    </main>
  );
}
