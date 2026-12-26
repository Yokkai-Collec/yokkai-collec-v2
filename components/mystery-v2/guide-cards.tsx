import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { IssuedCertificate } from "@/components/mystery-cards/certificate";
import { MysteryCard } from "@/components/mystery-cards/reveal";
import { Icon } from "./art";
import s from "./guide.module.css";

// Illustrations only. No auction payload, collection visit or certificate lookup.
const examples = {
  SSR: {
    name: "Taiga Kagami",
    anime: "Kuroko's Basketball",
    image: "/assets/premium-examples/bbdou-card-6.png",
    issue: {
      date: "2026-03-16T20:00:00Z",
      participants: 107,
      serial: 3,
      copies: 6,
      firstOwner: "Moka"
    }
  },
  LR: {
    name: "Roy Mustang",
    anime: "Fullmetal Alchemist: Brotherhood",
    image: "/assets/premium-examples/bbdou-card-5.png",
    issue: {
      date: "2026-05-04T19:00:00Z",
      participants: 126,
      serial: 1,
      copies: 2,
      firstOwner: "Akira"
    }
  }
};
type Rarity = keyof typeof examples;
const revealDuration = 1650;

function CardExample({
  rarity,
  select
}: {
  rarity: Rarity;
  select: () => void;
}) {
  const t = useTranslations("mysteryV2.guide");
  const label = useTranslations("collectionShared.certificate");
  const [progress, setProgress] = useState(0);
  const frame = useRef(0);
  const { name, anime, image } = examples[rarity];

  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  function reveal() {
    select();
    cancelAnimationFrame(frame.current);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setProgress(progress === 100 ? 0 : 100);
      return;
    }
    const start = performance.now();
    function tick(now: number) {
      const elapsed = Math.max(0, now - start);
      setProgress(Math.min(100, (100 * elapsed) / revealDuration));
      if (elapsed < revealDuration) frame.current = requestAnimationFrame(tick);
    }
    frame.current = requestAnimationFrame(tick);
  }
  return (
    <button
      type="button"
      className={s.card}
      onClick={reveal}
      data-kind={rarity}
    >
      <MysteryCard
        cardId={"example-" + rarity}
        card={{ name, anime, image, category: "ANIME/MANGA", rarity }}
        signature
        replay={0}
        progress={progress}
        position={rarity === "SSR" ? 0 : 1}
        labels={{
          zoom: label("zoom"),
          unknown: label("unknown"),
          noArt: label("noArt")
        }}
      />
      <span>
        <Icon name={progress === 100 ? "reset" : "spark"} size={15} />
        {t(progress === 100 ? "replay" : "try", { rarity })}
      </span>
    </button>
  );
}

export default function CardExamples() {
  const t = useTranslations("mysteryV2.guide");
  const [selected, select] = useState<Rarity>("LR");
  return (
    <div className={s.examples}>
      <CardExample rarity="SSR" select={() => select("SSR")} />
      <CardExample rarity="LR" select={() => select("LR")} />
      <div className={s.certificate} aria-live="polite">
        <IssuedCertificate
          compact={false}
          rarity={selected}
          issue={examples[selected].issue}
          note={t("example", { rarity: selected })}
        />
      </div>
    </div>
  );
}
