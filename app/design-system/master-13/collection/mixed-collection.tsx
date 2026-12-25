"use client";

import { useState, useSyncExternalStore } from "react";
import { PreviewCollection } from "./preview-collection";
import type { CollectedCard } from "@/lib/data/cards";
import { CollectionVisit, LocalMysteryCard } from "../gallery";
import { Certificate } from "./certificate";
import s from "@/components/mystery-cards/frames.module.css";
import fr from "../fr.json";
import en from "../en.json";

function subscribeToPlayer(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

export function MixedCollection({
  cards,
  guestCards,
  english
}: {
  cards: CollectedCard[];
  guestCards: CollectedCard[];
  english: boolean;
}) {
  const labels = english ? en : fr;
  // The fragment never reaches the server. Render Akira's demo on the first paint.
  const player = useSyncExternalStore(
    subscribeToPlayer,
    () => (window.location.hash === "#abdou" ? "abdou" : "akira"),
    () => null
  );
  const visiting = player !== "abdou";
  const [replay, setReplay] = useState<{ id: string; count: number } | null>(
    null
  );
  const visibleCards = visiting ? guestCards : cards;
  function playDemo() {
    const target = document.querySelector<HTMLElement>(
      "#collection-cards-list [data-demo-card]"
    );
    const id = target?.dataset.demoCard;
    if (!target || !id) return;
    target.scrollIntoView({ block: "center", behavior: "instant" });
    setReplay(previous => ({ id, count: (previous?.count ?? 0) + 1 }));
  }
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav
          className="yk-tabs text-sm font-semibold"
          aria-label={labels.switchPlayer}
        >
          <a
            className="yk-tab"
            href="#abdou"
            aria-current={!visiting ? "page" : undefined}
          >
            {labels.myCollection}
          </a>
          <a
            className="yk-tab"
            href="#akira"
            aria-current={visiting ? "page" : undefined}
          >
            {labels.guestCollection}
          </a>
        </nav>
        {visiting && (
          <button
            type="button"
            className={`yk-button text-sm ${s.demoButton}`}
            disabled={!player}
            onClick={playDemo}
          >
            {player ? labels.tryReveal : labels.preparing}
          </button>
        )}
      </div>
      <CollectionVisit key={visiting ? "akira" : "abdou"}>
        <PreviewCollection
          visitor={visiting}
          english={english}
          cards={visibleCards}
          categories={Array.from(
            new Set(visibleCards.map(card => card.category))
          ).sort()}
          pageHeading={
            <div>
              <p className="eyebrow">
                {visiting ? labels.guestPreview : labels.localCollection}
              </p>
              <h1 className="yk-title mt-3">
                {visiting ? "Akira" : labels.collection}
              </h1>
            </div>
          }
          renderPreviewCertificate={card =>
            card.instanceId.startsWith("demo-mystery-") && (
              <Certificate
                card={card}
                english={english}
                compact={!visiting}
                labels={labels.certificate}
              />
            )
          }
          renderPreviewCard={(card, open) => {
            if (!card.instanceId.startsWith("demo-mystery-")) return null;
            return (
              <LocalMysteryCard
                replay={replay?.id === card.instanceId ? replay.count : 0}
                signature={visiting}
                cardId={card.instanceId}
                card={{ ...card, anime: card.anime ?? "" }}
                labels={labels}
                position={Number(card.instanceId.split("-").pop())}
                onOpen={open}
              />
            );
          }}
        />
      </CollectionVisit>
    </>
  );
}
