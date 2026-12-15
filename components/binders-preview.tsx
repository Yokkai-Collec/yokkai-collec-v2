"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import "@/styles/market.css";
import { HomeBinders } from "@/components/home-binders";
import { CollectionView } from "@/components/collection";
import {
  hasPrestige,
  masterCardFor,
  type BinderPrestige
} from "@/lib/ui/binder-prestige";
import { BoosterReveal } from "@/components/boosters";
import type { CollectedCard, PaniniAlbumProgress } from "@/lib/data/cards";
import type {
  BinderHighlight,
  PackBinderGain
} from "@/lib/data/binder-discovery";
import "@/styles/home.css";
import "@/styles/collection.css";
import "@/styles/boosters.css";
const albums: PaniniAlbumProgress[] = [
  {
    binderKey: "series:10000000-0000-4000-8000-000000000001",
    license: "Jujutsu Kaisen",
    owned: 18,
    total: 24,
    percent: 75,
    favorite: true
  },
  {
    binderKey: "series:10000000-0000-4000-8000-000000000002",
    license: "Attack on Titan",
    owned: 23,
    total: 24,
    percent: 96,
    favorite: true
  },
  {
    binderKey: "series:10000000-0000-4000-8000-000000000003",
    license: "One Piece",
    owned: 32,
    total: 45,
    percent: 71,
    favorite: false
  },
  {
    binderKey: "series:10000000-0000-4000-8000-000000000004",
    license: "An extraordinarily long universe name to verify small screens",
    owned: 0,
    total: 15,
    percent: 0,
    favorite: false
  }
];
const popularity: Record<string, number> = {
  "Jujutsu Kaisen": 120,
  "Attack on Titan": 80,
  "One Piece": 200
};
const images = [
  "/assets/landing/gojou.webp",
  "/assets/landing/levi.webp",
  "/assets/landing/luffy.webp"
];
const cards: CollectedCard[] = Array.from({ length: 5 }, (_, i) => ({
  id: i === 3 ? "preview-card-0" : "preview-card-" + i,
  instanceId: "preview-copy-" + i,
  name: ["Satoru Gojo", "Levi", "Luffy", "Satoru Gojo", "Unknown preview"][i],
  category: "ANIME/MANGA",
  anime: albums[i % 3].license,
  rarity: i === 0 ? "LR" : i === 1 ? "SSR" : "SR",
  image: images[i % 3],
  catalogueImage: images[i % 3],
  customImageUrl: null,
  obtainedAt: "2026-10-29T10:00:00Z",
  shiny: false,
  isEvolved: false,
  isFirstOwner: true,
  folderId: null,
  binders: [
    {
      key: albums[i % 3].binderKey!,
      name: albums[i % 3].license,
      origin: "series"
    }
  ]
}));
const eventPreviewAlbums: PaniniAlbumProgress[] = [
  { ...albums[0], owned: 1, total: 1, percent: 100 },
  {
    binderKey: "series:0dd0e236-2f4d-4410-9e4b-c2f814910724",
    license: "Blackout",
    owned: 1,
    total: 2,
    percent: 50,
    favorite: false,
    image: "/assets/events/blackout/cards/satoru-gojo.gif"
  }
];
const eventPreviewCards = [
  { ...cards[0], owned: true },
  ...[
    ["Satoru Gojo (Blackout)", "/assets/events/blackout/cards/satoru-gojo.gif"],
    ["Sukuna (Blackout)", "/assets/events/blackout/cards/ryomen-sukuna.webp"]
  ].map(([name, image], index) => ({
    ...cards[0],
    id: `event-card-${index}`,
    instanceId: `event-copy-${index}`,
    name,
    image,
    catalogueImage: image,
    owned: index === 0,
    binders: [
      {
        key: eventPreviewAlbums[0].binderKey!,
        name: eventPreviewAlbums[0].license,
        origin: "series" as const,
        countsForCompletion: false
      },
      {
        key: eventPreviewAlbums[1].binderKey!,
        name: eventPreviewAlbums[1].license,
        origin: "series" as const,
        countsForCompletion: true
      }
    ]
  }))
];
const loadHome = async (): Promise<BinderHighlight[]> =>
  albums.slice(0, 3).map((a, i) => ({ ...a, image: images[i] }));
const loadGains = async (input: { id: string }[]): Promise<PackBinderGain[]> =>
  albums
    .slice(0, 3)
    .filter((_, i) => input.some(card => card.id === cards[i].id))
    .map((a, i) => ({ ...a, cardIds: [cards[i].id], added: 1 }));
const demoMaster = {
  worldRank: 2,
  masteredAt: "2026-12-14T16:30:00Z",
  masters: 7,
  players: 21400
};
export function BindersPreview({
  mode,
  initialMaster = false
}: {
  mode: string;
  initialMaster?: boolean;
}) {
  const noLR = mode === "prestige-no-lr";
  const isPrestige = mode === "prestige" || noLR;
  const binderSize = noLR ? 2 : 3;
  const [prestige, setPrestige] = useState<BinderPrestige>({
    key: albums[0].binderKey!,
    ...(initialMaster ? demoMaster : {}),
    stage: initialMaster ? 3 : 0,
    first: initialMaster ? cards[2].id : null,
    second: null,
    ready: !initialMaster,
    total: binderSize,
    owned: binderSize,
    ssr: 1,
    ssrInfinity: 1,
    lr: noLR ? 0 : 1,
    lrInfinity: noLR ? 0 : 1
  });
  const prestigeCards = cards
    .slice(0, 3)
    .map((card, i) => ({
      ...card,
      anime: "Prestige",
      prestige: hasPrestige(prestige, card.id, card.rarity),
      masterCard: masterCardFor(prestige, card.id),
      masterBadgeLabel: prestige.stage === 3 ? "Prestige Master" : undefined,
      isEvolved: i < 2,
      shiny: i === 1,
      binders: cards[0].binders
    }))
    .filter(card => !noLR || card.rarity !== "LR");
  const tg = useTranslations("gameUi");
  const isEventPreview = mode === "events";
  const previewAlbums = isPrestige
    ? [
        {
          ...albums[0],
          license: "Prestige",
          owned: binderSize,
          total: binderSize,
          percent: 100,
          prestigeStage: prestige.stage || undefined
        }
      ]
    : isEventPreview
      ? eventPreviewAlbums
      : albums;
  const [favorites, setFavorites] = useState(
    new Map(
      previewAlbums.map(a => [
        a.binderKey,
        mode === "discovery" ? false : a.favorite
      ])
    )
  );
  const [empty, setEmpty] = useState(false),
    [fail, setFail] = useState(false);
  const [decision, setDecision] = useState(false),
    [kept, setKept] = useState<string>();
  const [soldAll, setSoldAll] = useState(false);
  const [lockedCopies, setLockedCopies] = useState(
    new Set(["preview-copy-3", "preview-copy-1"])
  );
  return (
    <main
      className={mode === "home" ? "yk-home-main" : "yk-game-main"}
      style={{ padding: 16, maxWidth: 1440, margin: "0 auto", width: "100%" }}
    >
      <nav
        aria-label="Preview controls"
        style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 20 }}
      >
        <a
          className="yk-button yk-button-secondary"
          href="/design-system/binders-preview?mode=prestige&view=binders&binder=series:10000000-0000-4000-8000-000000000001&name=Prestige"
        >
          Prestige
        </a>
        {["home", "collection", "packs", "events"].map(item => (
          <a
            className="yk-button yk-button-secondary"
            key={item}
            href={"/design-system/binders-preview?mode=" + item}
          >
            {item}
          </a>
        ))}
      </nav>
      {mode === "home" ? (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button className="yk-button" onClick={() => setEmpty(!empty)}>
              Toggle empty
            </button>
            <button className="yk-button" onClick={() => setFail(!fail)}>
              Toggle failure
            </button>
          </div>
          <HomeBinders
            load={
              fail
                ? async () => {
                    throw Error("Fixture failure");
                  }
                : empty
                  ? async () => []
                  : loadHome
            }
          />
        </>
      ) : mode === "packs" ? (
        <>
          <div
            style={{
              display: "flex",
              gap: 8,
              flexWrap: "wrap",
              marginBottom: 20
            }}
          >
            <button
              className="yk-button"
              onClick={() => {
                setDecision(!decision);
                setKept(undefined);
                setSoldAll(false);
              }}
            >
              Toggle Decision Pack
            </button>
          </div>
          <BoosterReveal
            key={String(decision)}
            previewOnly
            cards={cards.map((c, i) => ({
              ...c,
              isNew: i < 3,
              copies: i === 3 ? 2 : 1
            }))}
            revealed={5}
            onReveal={() => {}}
            onReturn={() => {}}
            loadBinderGains={loadGains}
            decision={
              decision
                ? {
                    keptId: kept,
                    soldAll,
                    onKeep: async id => {
                      setKept(id);
                      return 0;
                    },
                    onSellAll: async () => {
                      setSoldAll(true);
                      return 0;
                    }
                  }
                : undefined
            }
          />
        </>
      ) : (
        <CollectionView
          previewMasterCard={
            isPrestige
              ? async (key, cardId) => {
                  const card = prestigeCards.find(item => item.id === cardId);
                  if (
                    !card ||
                    prestige.key !== key ||
                    prestige.stage !== 3 ||
                    prestige.masterCard
                  )
                    throw new Error("MASTER_CARD_UNAVAILABLE");
                  const next = {
                    ...prestige,
                    masterCard: {
                      cardId,
                      frame: "solstice" as const,
                      name: card.name,
                      image: card.image,
                      rarity: card.rarity,
                      owned: true
                    }
                  };
                  setPrestige(next);
                  return next;
                }
              : undefined
          }
          previewPrestige={
            isPrestige
              ? async (key, stage, id) => {
                  const next: BinderPrestige = {
                    ...prestige,
                    ...(stage === 3 ? demoMaster : {}),
                    key,
                    stage: stage as BinderPrestige["stage"],
                    ready: stage < 3,
                    first: stage === 1 ? id : prestige.first,
                    second: null
                  };
                  setPrestige(next);
                  return next;
                }
              : undefined
          }
          pageHeading={
            <div>
              <p className="eyebrow">{tg("everyCardYouOwn")}</p>
              <h1 className="yk-title mt-3">{tg("collection")}</h1>
            </div>
          }
          cards={
            isPrestige
              ? prestigeCards
              : isEventPreview
                ? eventPreviewCards.filter(card => card.owned)
                : cards.map(card => ({
                    ...card,
                    locked: lockedCopies.has(card.instanceId)
                  }))
          }
          categories={["ANIME/MANGA"]}
          previewOnly
          folders={[]}
          onLockCards={async ids => {
            setLockedCopies(current => new Set([...current, ...ids]));
          }}
          onSetLocked={async (id, locked) => {
            setLockedCopies(current => {
              const next = new Set(current);
              if (locked) next.add(id);
              else next.delete(id);
              return next;
            });
          }}
          loadPaniniAlbums={async options => {
            const items = previewAlbums
              .map(a => ({
                ...a,
                favorite: favorites.get(a.binderKey) ?? false
              }))
              .filter(
                a =>
                  (!options.query ||
                    a.license
                      .toLowerCase()
                      .includes(options.query.toLowerCase())) &&
                  (!options.favoritesOnly || a.favorite) &&
                  (!options.completedOnly ||
                    (a.total > 0 && a.owned === a.total))
              )
              .sort(
                (a, b) =>
                  Number(b.favorite) - Number(a.favorite) ||
                  (popularity[b.license] ?? 0) - (popularity[a.license] ?? 0) ||
                  b.percent - a.percent
              );
            return { items, total: items.length };
          }}
          loadPaniniAlbumCards={async options => {
            if (isPrestige) {
              const items = (options.requestableOnly ? [] : prestigeCards)
                .filter(card =>
                  card.name
                    .toLowerCase()
                    .includes(options.query?.toLowerCase() ?? "")
                )
                .map(card => ({ ...card, owned: true }));
              return {
                items,
                total: items.length,
                binderTotal: binderSize,
                binderOwned: binderSize,
                prestige
              };
            }
            const a = previewAlbums.find(a => a.binderKey === options.license);
            if (!a) return { items: [], total: 0 };
            const items = isEventPreview
              ? eventPreviewCards
                  .filter(card => !options.ownedOnly || card.owned)
                  .flatMap(card => {
                    const membership = card.binders?.find(
                      b => b.key === a.binderKey
                    );
                    return membership
                      ? [
                          {
                            ...card,
                            countsForCompletion: membership.countsForCompletion
                          }
                        ]
                      : [];
                  })
              : cards
                  .filter(c => c.binders?.some(b => b.key === a.binderKey))
                  .filter(
                    (card, index, matches) =>
                      matches.findIndex(copy => copy.id === card.id) === index
                  )
                  .map(c => ({ ...c, owned: true }));
            return {
              items,
              total: items.length,
              binderTotal: a.total,
              binderOwned: a.owned
            };
          }}
          onSetPaniniAlbumFavorite={async (key, favorite) => {
            setFavorites(current => new Map([...current, [key, favorite]]));
          }}
        />
      )}
    </main>
  );
}
