"use client";
import { PrestigeEmblem } from "@/components/prestige-emblem";
import demo from "./prestige-preview.module.css";
import { useMemo, useState } from "react";
import { matchesCardSearch } from "@/lib/ui/card-search";
import { sortCollection } from "@/lib/ui/collection-sort";
import { useTranslations } from "next-intl";
import "@/styles/market.css";
import { HomeBinders } from "@/components/home-binders";
import { CollectionView } from "@/components/collection";
import {
  hasPrestige,
  prestigeLimit,
  prestigeActive,
  masterCardFor,
  type BoardPreview,
  type LoadPrestigeBoard,
  type PrestigeBoardPage,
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
function demoRecords(stage: number, skipElite: boolean) {
  return {
    players: 21400,
    records: {
      ...(stage >= 1
        ? { 1: { rank: 128, at: "2026-12-06T09:30:00Z", reached: 1798 } }
        : {}),
      ...(stage >= 2 && !skipElite
        ? { 2: { rank: 16, at: "2026-12-11T14:00:00Z", reached: 141 } }
        : {})
    },
    ...(stage === 3 ? demoMaster : {})
  };
}
const demoAvatars = [
  "/assets/premium-examples/gojo-custom.gif",
  "/assets/landing/levi.webp",
  "/assets/landing/luffy.webp",
  "/assets/premium-examples/bbdou-showcase-5.gif",
  "/assets/premium-examples/bbdou-card-3.png",
  "/assets/premium-examples/bbdou-card-6.png"
];
const demoMaster = {
  worldRank: 2,
  masteredAt: "2026-12-14T16:30:00Z",
  masters: 7
};
export function BindersPreview({
  mode,
  previewCards,
  initialFirst,
  initialMasterCard,
  previewStage,
  missingCopy = false,
  initialMaster = false
}: {
  mode: string;
  initialMaster?: boolean;
  missingCopy?: boolean;
  initialFirst?: string;
  initialMasterCard?: string;
  previewStage?:
    "all-infinity" | "lr-infinity" | "elite" | "ssr-infinity" | "master";
  previewCards?: Pick<
    CollectedCard,
    "name" | "image" | "id" | "rarity" | "category"
  >[];
}) {
  const matchesFilter = (
    filter: string | readonly string[] | undefined,
    value: string
  ) =>
    !filter?.length ||
    (typeof filter === "string" ? filter === value : filter.includes(value));
  const noLR = mode === "prestige-no-lr";
  const isPrestige = mode === "prestige" || noLR || !!previewCards;
  const lrCount =
    previewCards?.filter(card => card.rarity === "LR").length ?? (noLR ? 0 : 1);
  const lrReady = !!previewCards && !!previewStage && lrCount > 0;
  const ssrCount =
    previewCards?.filter(card => card.rarity === "SSR").length ?? 1;
  const binderSize = previewCards?.length ?? (noLR ? 2 : 10);
  const maxStage =
    mode === "blackpink" && lrCount > 0 && binderSize < 10
      ? 3
      : prestigeLimit({
          total: binderSize,
          lr: lrCount,
          ssr: ssrCount
        });
  const skipElite = maxStage === 1;
  const ssrReady =
    !!previewCards &&
    (previewStage === "all-infinity" ||
      previewStage === "ssr-infinity" ||
      previewStage === "master") &&
    ssrCount > 0;
  function canAdvance(stage: number) {
    if (stage >= maxStage) return false;
    if (!previewCards) return true;
    return (
      stage === 0 ||
      (stage === 1 && lrReady) ||
      (stage === 2 && lrReady && (!ssrCount || ssrReady))
    );
  }

  const album = previewCards ? albums[2] : albums[0];
  const license =
    mode === "blackpink"
      ? "BLACKPINK"
      : previewCards
        ? album.license
        : "Prestige";
  const t = useTranslations("collectionUi.prestige");
  const [previewKey, setPreviewKey] = useState(0);
  const budgets: NonNullable<BinderPrestige["karas"]> =
    mode === "blackpink" ? [0, 1000, 1500] : [5400, 5950, 6650];
  function demoState(stage: BinderPrestige["stage"]): BinderPrestige {
    return {
      key: album.binderKey!,
      maxStage,
      ...demoRecords(stage, skipElite),
      ...(previewCards
        ? {
            karas: budgets,
            settled: {
              1: budgets[0],
              ...(stage >= 2 && !skipElite ? { 2: budgets[1] } : {}),
              ...(stage === 3 ? { 3: budgets[2] } : {})
            }
          }
        : {}),
      masterTitleId:
        maxStage === 3 && previewCards
          ? mode === "blackpink"
            ? "master_blackpink"
            : "master_one_piece"
          : undefined,
      stage,
      first: stage ? cards[2].id : null,
      second: null,
      ready: canAdvance(stage),
      total: binderSize,
      owned: binderSize,
      ssr: ssrCount,
      ssrInfinity: previewCards && !ssrReady ? 0 : ssrCount,
      lr: lrCount,
      lrInfinity: previewCards && !lrReady ? 0 : lrCount
    };
  }
  const missingId = missingCopy ? cards[1].id : undefined;
  function sampleStage(stage: BinderPrestige["stage"]): BinderPrestige {
    const state = demoState(stage);
    if (!missingCopy) return state;
    return {
      ...state,
      owned: binderSize - 1,
      ready: false,
      ssrInfinity: 0,
      masterCard:
        stage === 3
          ? {
              cardId: cards[0].id,
              frame: "solstice",
              owned: true,
              name: cards[0].name,
              image: cards[0].image,
              rarity: cards[0].rarity
            }
          : null
    };
  }
  const [prestige, setPrestige] = useState(() => {
    const chosen = previewCards?.find(card => card.id === initialFirst);
    const master =
      maxStage === 3 && previewStage === "master" && initialMasterCard
        ? previewCards?.find(card => card.id === initialMasterCard)
        : undefined;
    return chosen
      ? {
          ...demoState(
            previewStage === "master"
              ? maxStage
              : !skipElite &&
                  (previewStage === "elite" || previewStage === "ssr-infinity")
                ? 2
                : 1
          ),
          first: chosen.id,
          masterCard: master
            ? {
                ...master,
                cardId: master.id,
                frame: "solstice" as const,
                owned: true,
                isEvolved: master.rarity === "LR" || master.rarity === "SSR"
              }
            : null
        }
      : sampleStage(initialMaster ? maxStage : 0);
  });
  const previewBoard: LoadPrestigeBoard = async (_, stage, offset, limit) => {
    const records = demoRecords(3, skipElite);
    const entry =
      stage === 3
        ? {
            rank: demoMaster.worldRank,
            at: demoMaster.masteredAt,
            reached: demoMaster.masters
          }
        : records.records[stage];
    const myRank =
      prestigeActive(prestige) && prestige.stage >= stage && entry
        ? entry.rank
        : null;
    const total = entry?.reached ?? 0;
    const names = [
      "Kairo",
      "Namiya",
      "Sora",
      "Mochi",
      "Minato",
      "Shiro",
      "Akira",
      "Luna",
      "Kuma",
      "Ren",
      "Hoshi",
      "Yuna"
    ];
    const items: PrestigeBoardPage["items"] = Array.from(
      { length: Math.max(0, Math.min(limit, total - offset)) },
      (_, i) => {
        const rank = offset + i + 1;
        const mine = rank === myRank;
        const index = rank - (myRank && rank > myRank ? 1 : 0);
        const id = index <= 6 ? ((index - 1 + stage * 2) % 6) + 1 : index;
        const n = (id - 1) % names.length;
        const delta = rank - (entry?.rank ?? 1);
        const step = stage === 3 ? 3600000 : stage === 2 ? 1500000 : 240000;
        return {
          playerId: mine ? "me" : String(id),
          rank,
          mine,
          avatar: mine
            ? "/assets/premium-examples/bbdou-avatar.jpeg"
            : demoAvatars[n % demoAvatars.length],
          profileStyle: {
            active: mine || n % 3 === 0,
            proMonths: 8,
            proStreak: 8,
            proBadgeMonth: mine ? 7 : null,
            style: {
              avatarFrame: mine ? "crystal" : n % 3 === 0 ? "orbit" : "none"
            }
          },
          name: mine ? "BBDou" : names[n] + (id > names.length ? id : ""),
          at: new Date(
            Date.parse(entry?.at ?? demoMaster.masteredAt) + delta * step
          ).toISOString()
        };
      }
    );
    return { total, myRank, myIndex: myRank ? myRank - 1 : null, items };
  };
  const prestigeCards = useMemo(() => {
    const source = previewCards
      ? previewCards.map((card, index) => ({
          ...cards[0],
          ...card,
          instanceId: "copy-" + card.id,
          catalogueImage: card.image,
          obtainedAt: new Date(
            Date.UTC(2026, 11, 14, 0, 0, index)
          ).toISOString(),
          isFirstOwner: false
        }))
      : [
          ...cards.slice(0, 3),
          ...Array.from({ length: noLR ? 0 : 7 }, (_, i) => ({
            ...cards[2],
            id: "preview-extra-" + i,
            instanceId: "preview-copy-extra-" + i,
            name: "Prestige " + (i + 4),
            rarity: "SR" as const,
            image: images[i % 3]
          }))
        ];
    return source
      .map((card, i) => ({
        ...card,
        anime: license,
        prestige: hasPrestige(prestige, card.id, card.rarity),
        masterCard: masterCardFor(prestige, card.id),
        prestigeStage: prestigeActive(prestige) ? prestige.stage : undefined,
        isEvolved: previewCards
          ? (lrReady && card.rarity === "LR") ||
            (ssrReady && card.rarity === "SSR")
          : i < 2,
        shiny: !previewCards && i === 1,
        binders: [
          { key: album.binderKey!, name: license, origin: "series" as const }
        ]
      }))
      .filter(card => !noLR || card.rarity !== "LR");
  }, [prestige, previewCards, album, license, noLR, lrReady, ssrReady]);
  const previewPlayerCards: BoardPreview["cards"] = async (
    id,
    { license: key, query = "", page = 1, pageSize = 24 }
  ) => {
    if (key !== prestige.key) throw new Error("BINDER_KEY_REQUIRED");
    const mine = id === "me";
    const index = Number(id);
    const stage = mine
      ? prestige.stage
      : maxStage === 3 &&
          index <= demoMaster.masters - Number(prestige.stage === 3)
        ? 3
        : !skipElite && index <= 141 - Number(prestige.stage >= 2)
          ? 2
          : 1;
    const picked = mine
      ? prestigeCards.find(card => card.id === prestige.first)
      : prestigeCards[index % Math.min(20, prestigeCards.length)];
    const master =
      prestigeCards[(index + 1) % Math.min(12, prestigeCards.length)];
    const state: BinderPrestige = mine
      ? { ...prestige }
      : {
          ...demoState(stage),
          first: picked?.id ?? null,
          masterCard:
            stage === 3
              ? {
                  cardId: master.id,
                  frame: "solstice",
                  name: master.name,
                  rarity: master.rarity,
                  image: master.image,
                  category: master.category,
                  isEvolved: master.rarity === "LR" || master.rarity === "SSR",
                  owned: true
                }
              : null
        };
    const decorate = (card: (typeof prestigeCards)[number]) => ({
      ...card,
      owned: true,
      prestige: hasPrestige(state, card.id, card.rarity),
      masterCard: masterCardFor(state, card.id),
      prestigeStage: prestigeActive(state) ? stage : undefined,
      isEvolved: mine
        ? card.isEvolved
        : (stage >= 2 && card.rarity === "LR") ||
          (stage === 3 && card.rarity === "SSR")
    });
    if (picked) state.firstCard = decorate(picked);
    const matches = prestigeCards.filter(card =>
      matchesCardSearch(query, [card.name, card.anime])
    );
    return {
      prestige: state,
      binderOwned: binderSize,
      binderTotal: binderSize,
      total: matches.length,
      items: matches.slice((page - 1) * pageSize, page * pageSize).map(decorate)
    };
  };
  const [social] = useState(() => ({
    likes: new Set<string>(),
    requests: new Set<string>(),
    blocks: new Set<string>()
  }));
  const previewProfile: BoardPreview["profile"] = player => {
    const id = player.playerId;
    const person = {
      id,
      pseudo: player.name,
      avatarUrl: player.avatar,
      profileStyle: player.profileStyle
    };
    const friend = !player.mine && Number(id) % 2 === 1;
    const likeState = () => ({
      likes: 32 + (player.rank % 17) + Number(social.likes.has(id)),
      likedByMe: social.likes.has(id)
    });
    const messages: import("@/lib/data/private-messages").PrivateMessage[] = [];
    const otherCards = prestigeCards.map((card, i) => ({
      ...card,
      instanceId: id + "-" + i,
      prestige: false,
      masterCard: undefined,
      prestigeStage: undefined
    }));
    // Mix rarities in the demo instead of copying one row of the sorted binder.
    const pool = otherCards.slice(0, 40);
    const stride = pool.length === 40 ? 3 : 1;
    const offset = player.mine ? 0 : Number(id);
    const featuredCards = Array.from(
      { length: Math.min(player.profileStyle?.active ? 10 : 5, pool.length) },
      (_, index) => pool[(offset + index * stride) % pool.length]
    );
    return {
      featuredItems: async () => ({
        items: [
          {
            id: prestige.key,
            kind: "binder",
            binderKey: prestige.key,
            license,
            image: featuredCards[0]?.image,
            owned: binderSize,
            total: binderSize,
            percent: 100
          }
        ],
        binderKeys: [prestige.key],
        folderIds: []
      }),
      profile: async () => ({
        ...person,
        bio: "",
        bannerCard: otherCards[0] ?? null,
        friendshipStatus: player.mine
          ? "self"
          : friend
            ? "accepted"
            : social.requests.has(id)
              ? "outgoing"
              : "none",
        isPublic: true,
        canViewCollection: true,
        featuredCards,
        friends: [],
        friendsVisible: false,
        cardCount: binderSize,
        distinctCardCount: binderSize
      }),
      wishlist: async () => [],
      details: async () => ({
        joinedAt: "2026-10-14T12:00:00Z",
        interests: { anime: [], games: [], kpop: [], other: [] },
        widgets: [],
        widgetCategories: [],
        bannerUrl: null,
        boostersOpened: 255,
        lrCount,
        ssrCount,
        mutualFriends: [],
        favoriteAlbums: [],
        activity: []
      }),
      friendCollection: async () => otherCards,
      friendAlbums: async () => ({
        items: previewAlbums,
        total: previewAlbums.length
      }),
      friendAlbumCards: previewPlayerCards,
      blocked: async () => (social.blocks.has(id) ? [person] : []),
      moderation: {
        block: async () => {
          social.blocks.add(id);
        },
        unblock: async () => {
          social.blocks.delete(id);
        },
        report: async () => {},
        list: async () => []
      },
      friendAction: {
        send: async () => social.requests.add(id),
        respond: async () => true,
        unblock: async () => social.blocks.delete(id)
      },
      engagement: async () => likeState(),
      like: async (_, liked) => {
        if (liked) social.likes.add(id);
        else social.likes.delete(id);
        return likeState();
      },
      messages: {
        list: async () => ({
          viewerId: "me",
          items: [...messages],
          next: null
        }),
        markRead: async () => {},
        send: async (recipientId, text, messageId, gifUrl) => {
          const item = {
            id: messageId,
            recipientId,
            senderId: "me",
            text,
            gifUrl,
            createdAt: new Date().toISOString()
          };
          messages.push(item);
          return item;
        }
      },
      trades: {
        friendships: async () => ({
          friends: [person],
          incoming: [],
          outgoing: []
        }),
        listOffers: async () => [],
        context: async () => ({
          friend: person,
          balance: 0,
          ownCards: prestigeCards,
          friendCards: otherCards
        }),
        create: async () => "preview",
        cancel: async () => true,
        respond: async () => true
      }
    };
  };
  const tg = useTranslations("gameUi");
  const isEventPreview = mode === "events";
  const previewAlbums = isPrestige
    ? [
        {
          ...album,
          license,
          owned: prestige.owned,
          total: binderSize,
          percent: (100 * prestige.owned) / binderSize,
          prestigeStage: prestigeActive(prestige)
            ? prestige.stage || undefined
            : undefined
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
      {previewCards ? null : initialMaster && isPrestige ? (
        <nav className={demo.ranks} aria-label={t("title")}>
          {([1, 2, 3] as const).map(rank =>
            rank > maxStage ? null : (
              <button
                type="button"
                key={rank}
                aria-pressed={prestige.stage === rank}
                onClick={() => {
                  setPrestige(sampleStage(rank));
                  setPreviewKey(n => n + 1);
                }}
              >
                <PrestigeEmblem stage={rank} />
                <strong>{t("rank" + rank)}</strong>
              </button>
            )
          )}
        </nav>
      ) : (
        <nav
          aria-label="Preview controls"
          style={{
            display: "flex",
            gap: 10,
            flexWrap: "wrap",
            marginBottom: 20
          }}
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
      )}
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
          key={previewKey}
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
                      category: card.category,
                      isEvolved: card.isEvolved,
                      shiny: card.shiny,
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
          previewBoard={{
            load: previewBoard,
            cards: previewPlayerCards,
            profile: previewProfile
          }}
          previewPrestige={
            isPrestige
              ? async (key, stage, id) => {
                  if (
                    stage !== prestige.stage + 1 ||
                    !canAdvance(prestige.stage)
                  )
                    throw new Error("PRESTIGE_NOT_READY");
                  const next: BinderPrestige = {
                    ...prestige,
                    ...demoRecords(stage, skipElite),
                    settled: demoState(stage as BinderPrestige["stage"])
                      .settled,
                    key,
                    stage: stage as BinderPrestige["stage"],
                    ready: canAdvance(stage),
                    first: stage === 1 ? id : prestige.first,
                    second: null
                  };
                  if (previewCards && next.first) {
                    const url = new URL(window.location.href);
                    url.searchParams.set("first", next.first);
                    if (stage === 1 && ssrReady)
                      url.searchParams.set("stage", "all-infinity");
                    if (stage === 2)
                      url.searchParams.set(
                        "stage",
                        ssrReady ? "ssr-infinity" : "elite"
                      );
                    if (stage === 3) url.searchParams.set("stage", "master");
                    window.history.replaceState(window.history.state, "", url);
                  }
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
              ? missingCopy
                ? prestigeCards.filter(card => card.id !== missingId)
                : prestigeCards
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
              const matches = (
                options.requestableOnly ? [] : prestigeCards
              ).filter(
                card =>
                  matchesFilter(options.rarity, card.rarity) &&
                  matchesFilter(options.category, card.category) &&
                  matchesCardSearch(options.query ?? "", [
                    card.name,
                    card.anime
                  ])
              );
              const ordered =
                options.sort && previewCards
                  ? sortCollection(matches, options.sort)
                  : matches;
              const size = options.pageSize ?? ordered.length;
              const offset = ((options.page ?? 1) - 1) * size;
              return {
                items: ordered
                  .slice(offset, offset + size)
                  .map(card => ({ ...card, owned: card.id !== missingId })),
                total: ordered.length,
                binderTotal: binderSize,
                binderOwned: prestige.owned,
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
