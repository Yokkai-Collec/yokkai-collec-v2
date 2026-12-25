"use client";

import Link from "next/link";
import { useState } from "react";
import { CatalogueCardModal } from "@/components/community-views";
import { YokaiCard } from "@/components/yokai-card";
import { Modal } from "@/components/ui";
import { PreviewCollection } from "./preview-collection";
import type { CollectedCard } from "@/lib/data/cards";
import fr from "../fr.json";
import en from "../en.json";
import { CollectionVisit, LocalMysteryCard } from "../gallery";
import { Certificate } from "./certificate";
import s from "@/components/mystery-cards/certificate.module.css";

// Historical results, independent of the current inventory and the V2 threshold.
const sales = [
  {
    name: "EMILIA",
    rarity: "LR",
    anime: "Re:ZERO -Starting Life in Another World-",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/b9a09d4cbdfeca783d81e58321b71a808ae9385fa403d270584b09d402015583-3b16754d536665f2",
    date: "2026-11-18T18:00:00Z",
    participants: 14,
    bids: 31,
    price: 5150,
    marketValue: 5980
  },
  {
    name: "KAZUTORA HANEMIYA",
    rarity: "SSR",
    anime: "Tokyo Revengers",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/1f6e93d3c889a6db201dd5aed82ae38b74c5f5b15c071335170a07146e7e5010-d09e5fa392f83f5f",
    date: "2026-12-05T10:00:00Z",
    participants: 21,
    bids: 54,
    price: 600,
    marketValue: 410
  }
] as const;

const cards = sales.map((sale, i): CollectedCard => ({
  id: "archive-" + i,
  instanceId: "demo-mystery-archive-" + i,
  name: sale.name,
  rarity: sale.rarity,
  anime: sale.anime,
  category: "ANIME/MANGA",
  image: sale.image,
  catalogueImage: sale.image,
  obtainedAt: sale.date,
  shiny: false,
  isEvolved: false,
  isFirstOwner: true,
  folderId: null,
  customImageUrl: null
}));

type Role = "owner" | "visitor" | "showcase";

export function CertificatePreview({
  role,
  ssr,
  english
}: {
  role: Role;
  ssr: boolean;
  english: boolean;
}) {
  const labels = english ? en : fr;
  const t = labels.certificate;
  const initial = cards[ssr ? 1 : 0];
  const [selected, setSelected] = useState(initial);
  const [show, setShow] = useState(true);
  const [notice, setNotice] = useState(false);
  const saleFor = (card: CollectedCard) =>
    sales[cards.findIndex(c => c.id === card.id)];
  const certificate = (card: CollectedCard) => (
    <Certificate
      card={card}
      english={english}
      compact={role === "owner"}
      labels={t}
      history={saleFor(card)}
    />
  );
  return (
    <CollectionVisit>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <nav className={s.views} aria-label={t.view}>
          {(["owner", "visitor", "showcase"] as const).map(view => (
            <Link
              key={view}
              href={`?certificate=${view}&card=${selected.rarity.toLowerCase()}`}
              aria-current={role === view ? "page" : undefined}
              scroll={false}
            >
              {t[view]}
            </Link>
          ))}
        </nav>
        <p className="text-sm text-ink-2">{t.preview}</p>
      </div>
      {role === "showcase" ? (
        <>
          <div className="yk-card-grid">
            {cards.map(card => (
              <button
                key={card.id}
                type="button"
                aria-label={card.name}
                aria-haspopup="dialog"
                onClick={() => {
                  setSelected(card);
                  setShow(true);
                }}
              >
                <YokaiCard {...card} />
              </button>
            ))}
          </div>
          {show && (
            <CatalogueCardModal
              key={selected.id}
              selected={selected}
              onClose={() => setShow(false)}
              adapter={{
                certificate: (
                  <div className="mt-4">{certificate(selected)}</div>
                ),
                previewAction: () => setNotice(true),
                get: async () => ({
                  card: selected,
                  marketValue: saleFor(selected).marketValue,
                  activeAuctionId: null,
                  wishlisted: false,
                  ownerCount: 1,
                  owners: [{ private: true }]
                }),
                toggle: async () => {
                  setNotice(true);
                  return false;
                }
              }}
            />
          )}
          <Modal
            open={notice}
            onClose={() => setNotice(false)}
            title={t.preview}
          >
            <p>{t.offline}</p>
          </Modal>
        </>
      ) : (
        <PreviewCollection
          visitor={role === "visitor"}
          english={english}
          initialSelectedId={initial.instanceId}
          cards={cards}
          categories={["ANIME/MANGA"]}
          pageHeading={<h1 className="yk-title">{labels.collection}</h1>}
          renderPreviewCertificate={certificate}
          renderPreviewCard={(card, open) =>
            open && (
              <LocalMysteryCard
                cardId={card.instanceId}
                replay={0}
                signature
                card={{ ...card, anime: card.anime ?? "" }}
                labels={labels}
                position={cards.findIndex(c => c.id === card.id)}
                onOpen={() => {
                  setSelected(card);
                  open();
                }}
              />
            )
          }
        />
      )}
    </CollectionVisit>
  );
}
