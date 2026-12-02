"use client";

import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from "react";
import { setInvocationCardBack } from "@/app/shop/actions";
import {
  CardBack,
  YokaiCard,
  type YokaiCardProps
} from "@/components/yokai-card";
import { CardBackInvocationPreview } from "@/components/card-back-invocation-preview";
import { CompatibleCardList } from "@/components/compatible-card-list";
import {
  EventBannerClockIcon,
  EventBannerCountdown
} from "@/components/event-banner";
import { Topbar } from "@/components/topbar";
import { Button, Karas, Modal } from "@/components/ui";
import { AUTH_EVOLUTION_CARDS } from "@/lib/auth/showcase-cards";
import { invalidatePlayerSnapshots } from "@/lib/data/cards";
import {
  CARD_COSMETIC_DISPLAY,
  CARD_COSMETIC_COLOR_ORDER,
  CARD_COSMETIC_TIERS,
  cardCosmeticEligibility,
  cardCosmeticFinish,
  cardCosmeticPreviewLoadout,
  cosmeticCollectionHref,
  cosmeticLabelRarity,
  cosmeticNameId,
  cosmeticOfferAnchor,
  replayCardCosmeticColor,
  type CardCosmeticColorFamily,
  type CardCosmeticShop,
  type CardCosmeticTier
} from "@/lib/ui/card-cosmetics";
import { createClient } from "@/utils/supabase/client";

export type CosmeticShopState = CardCosmeticShop;
type CosmeticShopItem = CardCosmeticShop["items"][number];
type ShopView = CardCosmeticTier | "backs";

const DEFAULT_PREVIEW_CARD = {
  name: "Satoru Gojo",
  category: "ANIME/MANGA",
  anime: "Jujutsu Kaisen",
  image: "/assets/premium-examples/gojo-original.png"
};

const [gogetaPreview, hawksPreview] = AUTH_EVOLUTION_CARDS;

const COSMETIC_PREVIEW_CARDS: Partial<
  Record<string, Pick<YokaiCardProps, "name" | "category" | "anime" | "image">>
> = {
  christmas_frame_ssr: {
    name: "Zuko",
    category: "SERIE",
    anime: "Avatar: The Last Airbender",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/c538ee85a1cff2e14b4d2e3c7f7c992d7a73d5055f8838a72960685ff874bb80"
  },
  christmas_frame_lr: {
    name: "Sasuke Uchiha",
    category: "ANIME/MANGA",
    anime: "Naruto",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/d176b66e5ff7f769ba1d62314f74a6497e0f0f33e1ad8c3b5492fb6dff7bcff0-c6f1e7f3-c0f0-46f4-b9da-9410dd1f699b"
  },
  showcase_love_ssr: {
    name: "Ahri",
    category: "VIDEO GAMES",
    anime: "K/DA",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/af015720bcef64537375a5e4d0bfcd888c077850cfdb1b3733534ede1648e81f-7a703ade-016c-457a-8533-c4cfc370487c"
  },
  showcase_love_lr: {
    name: "Usagi Tsukino",
    category: "ANIME/MANGA",
    anime: "Sailor Moon",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/25ad1918b82201eceb2cb2cad36eeeae00e31cc396aae9cf328a76cdcb2031fd-27e493973f208a46"
  },
  frame_halo_ssr: {
    name: "Alien X",
    category: "SERIE",
    anime: "Ben 10",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/c00d2aff19b660c8dc6cfc7d204812849e7d922bedb1dc1fe969d60bc9204a87"
  },
  frame_halo_lr: {
    name: "Zelda",
    category: "VIDEO GAMES",
    anime: "The Legend of Zelda",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/ab7d88d5e4850041c6672217ca73ba1ae778840dc07a7081e2d8fe2ae0d374b2"
  },
  showcase_vhs_ssr: {
    name: "Nightmare",
    category: "VIDEO GAMES",
    anime: "Five Nights at Freddy's",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/7b1de535f8681eafd9cfcac49ef3288e9beff402426cf4338483fbb58db9c26b"
  },
  showcase_vhs_lr: {
    name: "Jinx",
    category: "VIDEO GAMES",
    anime: "Arcane",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/cf3dd309e02bb68b94d23f9189d323cf243cb8e011c82a6ba3d1b7cef9835191-c78427a0-826b-4f1b-b156-ea2314deecfa"
  },
  showcase_cyber_ssr: {
    name: "Doja Cat",
    category: "ARTIST",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/4723a30f988da246da0548acf53296c7eb6a48077679099f930038f17013bf30"
  },
  showcase_cyber_lr: {
    name: "Mitsuha Miyamizu",
    category: "ANIME/MANGA",
    anime: "Your Name.",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/eff2161dfbe349bab4c21210294a9cfb00686ac92ee3fe64d84e91f929beb806-c4a63624a7d947f5"
  },
  showcase_sakura_ssr: {
    name: "Byakuya Kuchiki",
    category: "ANIME/MANGA",
    anime: "Bleach",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/e0679ec74939064e800eaa602c693aba2c4118472fa060b3ea7ed5bdff6bd622-181449b7-7d5c-4c92-8097-1bffb29a97a9"
  },
  showcase_sakura_lr: {
    name: "Violet Evergarden",
    category: "ANIME/MANGA",
    anime: "Violet Evergarden",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/f7124cf981204554e2f033982c9039ec9639b29435d9e81472c4b6fa5c8e7f72-d21c7a684ec20c1b"
  },
  showcase_frost_ssr: {
    name: "Aokiji Kuzan",
    category: "ANIME/MANGA",
    anime: "One Piece",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/f54c330d1ae60f71162c9abd2ccac4a6a4da63999accdd0534fe1e50ed3c2b79-46aae05fa390de13"
  },
  showcase_frost_lr: {
    name: "Toshiro Hitsugaya",
    category: "ANIME/MANGA",
    anime: "Bleach",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/ff91ce70bca3636ba8e7b382b3728b63d8ac28da41d945a6d10a20726f7b4c1e-638cd7a0-ff71-4e76-8709-f6ff3f587a7c"
  },
  showcase_embers_ssr: {
    name: "Heatblast",
    category: "SERIE",
    anime: "Ben 10",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/1c2013473fbecc67e7518fd302ba167d917233c5b0d23c7a674fd939e994b497"
  },
  showcase_embers_lr: {
    name: "Endeavor",
    category: "ANIME/MANGA",
    anime: "My Hero Academia",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/14b9a1d94fa14f5b4f1e472ec7ce2e4d66de70ff4d2cf9b3db8249bbae222db6-5e716beb-2eb1-40fe-9756-1ba0fd1ba43f"
  },
  showcase_sparkles_ssr: {
    name: "Jeff Buckley",
    category: "ARTIST",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/519a13eb58d1014739dea2d4d4d9b01698c365f3c2348362107cea6797e23782-6ddff2da-42d4-4e1a-bc05-cf1f7519cce2"
  },
  showcase_sparkles_lr: {
    name: "Ranni",
    category: "VIDEO GAMES",
    anime: "Elden Ring",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/e570c5fe835e1ead6f92ce48ce2abe118072f1d666406a1d50bba2b5ecc3b7d7"
  },
  showcase_rain_ssr: {
    name: "Jayce",
    category: "VIDEO GAMES",
    anime: "Arcane",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/c1edf93b6e8fa0e5b3912c53ba541a286d98c22f63a7d5fc50adc0f63fdcf787-650df176-93ff-424b-af68-a5b8e9df8ea6"
  },
  showcase_rain_lr: {
    name: "Batman",
    category: "COMICS",
    anime: "DC Comics",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/6fbb06831e22dac6a00f5fcd1ba7e7360c9b6b4e391d95721204b388d0c21573"
  },
  burned_card_ssr: {
    name: "Ace Portgas",
    category: "ANIME/MANGA",
    anime: "One Piece",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/b00314a71fc796bc930e55169261d8dd5f13276a89913cf8f66491f209e6170a-7b85adf2468d2b26"
  },
  burned_card_lr: {
    name: "Monkey D. Luffy",
    category: "ANIME/MANGA",
    anime: "One Piece",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/179acf9606ae902fe7d9779d2f004084d756516cf43e11deb881ad43145d4a89-1462c1e799f9fc87"
  },
  cracked_glass_ssr: {
    name: "Magneto",
    category: "COMICS",
    anime: "Marvel",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/af4520b58fd80edba71e1520f41d7ef5fefe14151a95cf6264159f89fe651106"
  },
  cracked_glass_lr: {
    name: "Omni-Man",
    category: "COMICS",
    anime: "Invincible",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/9d9e5a38f9abc7ef3df4d26f48fd7a328eea8f4a78b14bd087518700a029ef72"
  },
  infinity_reflection_ssr: {
    name: "Shinobu Kochou",
    category: "ANIME/MANGA",
    anime: "Demon Slayer: Kimetsu no Yaiba",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/21c55e15afc9bd1f6c99337b41e4baf29b3559c30e57ba8bc86b5f9d1cd767ac-842ae1f0ef4b3bc7"
  },
  infinity_reflection_lr: {
    name: "2B",
    category: "VIDEO GAMES",
    anime: "Nier Automata",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/1d5901b85ea0dd04b17526f95929e75cd274a836b82fb9548fd0984a66c8b972"
  },
  infinity_lightning_ssr: hawksPreview,
  infinity_lightning_lr: gogetaPreview,
  silver_screen_ssr: {
    name: "Kento Nanami",
    category: "ANIME/MANGA",
    anime: "Jujutsu Kaisen",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/187b65b47ba9f23140287357ecabb8310b2c324279138404862fea74b7544fb9-8fe54efc6733eb81"
  },
  violet_dusk_lr: {
    name: "Thomas Shelby",
    category: "SERIE",
    anime: "Peaky Blinders",
    image:
      "https://api.yokkai-collec.com/storage/v1/object/public/card-images/9028177f6732f1f0dfa589d26feaceead37e29b9dc3518ad111cd2721f6f36dc"
  }
};

function offerColor(item: CosmeticShopItem) {
  return cardCosmeticFinish(item.id)?.color;
}

function offerGroupKey(id: string, family: CardCosmeticColorFamily) {
  return `${family}-${cosmeticLabelRarity(id)}`;
}

const CosmeticCardPreview = memo(function CosmeticCardPreview({
  item,
  tier
}: {
  item: CosmeticShopItem;
  tier: ShopView;
}) {
  const infinityRarity = CARD_COSMETIC_DISPLAY[item.id]?.infinityRarity;
  const rarity = infinityRarity ?? (tier === "ssr" ? "SSR" : "LR");
  const previewKey = infinityRarity
    ? `infinity_${cardCosmeticFinish(item.id)?.family}_${rarity.toLowerCase()}`
    : `${cosmeticNameId(item.id)}_${tier}`;
  const preview = COSMETIC_PREVIEW_CARDS[previewKey] ?? DEFAULT_PREVIEW_CARD;
  return (
    <div className="yk-cosmetic-preview-card" aria-hidden="true">
      {item.kind === "back" ? (
        <CardBack cosmetic={item.id} />
      ) : (
        <YokaiCard
          {...preview}
          rarity={rarity}
          isEvolved={Boolean(infinityRarity)}
          animated={false}
          christmasMotion="full"
          cosmetics={cardCosmeticPreviewLoadout(item.id)}
        />
      )}
    </div>
  );
});
type Notice = "insufficient" | "priceChanged" | "purchaseFailed";

function CosmeticSaleCountdown({
  endsAt,
  onExpire
}: {
  endsAt: string;
  onExpire: (endsAt: string) => void;
}) {
  const t = useTranslations("cosmeticShop");
  const [now, setNow] = useState<number>();

  useEffect(() => {
    const deadline = Date.parse(endsAt);
    if (!Number.isFinite(deadline)) return;
    const tick = () => {
      const current = Date.now();
      if (current >= deadline) {
        window.clearInterval(timer);
        onExpire(endsAt);
      } else {
        setNow(current);
      }
    };
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    tick();
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [endsAt, onExpire]);

  return (
    <p className="yk-cosmetic-sale-countdown">
      <EventBannerClockIcon />
      <span>{t("saleEndsIn")}</span>
      <EventBannerCountdown end={endsAt} now={now} />
    </p>
  );
}

function CosmeticPrice({
  price,
  regularPrice
}: Pick<CosmeticShopItem, "price" | "regularPrice">) {
  const t = useTranslations("cosmeticShop");
  const format = useFormatter();
  if (regularPrice == null) return <Karas amount={price} />;

  return (
    <span className="yk-cosmetic-price">
      <span className="yk-cosmetic-price-discount">
        <span className="sr-only">
          {t("regularPrice", { amount: regularPrice })}
        </span>
        <del aria-hidden="true">{format.number(regularPrice)}</del>
        <span className="yk-cosmetic-price-pro">{t("proDiscount")}</span>
      </span>
      <Karas amount={price} />
    </span>
  );
}

export function CosmeticShop({
  account,
  name,
  initial,
  offerId
}: {
  account: ReactNode;
  name?: string;
  initial: CosmeticShopState | null;
  offerId?: string;
}) {
  const t = useTranslations("cosmeticShop");
  const offer = initial?.items.find(item => item.id === offerId);
  const [view, setView] = useState<ShopView>(
    offer?.kind === "back"
      ? "backs"
      : offer
        ? (CARD_COSMETIC_DISPLAY[offer.id]?.tier ?? "ssr")
        : "ssr"
  );
  const [finishes, setFinishes] = useState<Record<string, string>>(() => {
    if (!offer) return {};
    const family = cardCosmeticFinish(offer.id)?.family;
    return family ? { [offerGroupKey(offer.id, family)]: offer.id } : {};
  });
  const format = useFormatter();
  const [shop, setShop] = useState(initial);
  const [selected, setSelected] = useState<CosmeticShopItem | null>(null);
  const expireSales = useCallback((endsAt: string) => {
    setShop(
      current =>
        current && {
          ...current,
          items: current.items.filter(item => item.saleEndsAt !== endsAt)
        }
    );
    setSelected(current => (current?.saleEndsAt === endsAt ? null : current));
  }, []);
  const [compatibility, setCompatibility] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [backPreview, setBackPreview] = useState<{
    id?: string;
    name: string;
  } | null>(null);
  const selectedEligibility =
    selected && selected.kind !== "back"
      ? cardCosmeticEligibility(selected.id)
      : undefined;
  const [quantity, setQuantity] = useState("1");
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState<Notice>();
  const [backFeedback, setBackFeedback] = useState<"saved" | "failed">();
  const [purchaseResult, setPurchaseResult] = useState<{
    id: string;
    quantity: number;
  }>();
  const purchasing = useRef(false);
  const requestId = useRef<string>(null);
  const units = Number(quantity);
  const maxQuantity =
    selected && shop
      ? selected.kind === "back"
        ? Number(shop.balance >= selected.price && selected.quantity === 0)
        : Math.floor(shop.balance / selected.price)
      : 0;
  const canPurchase =
    Number.isInteger(units) && units > 0 && units <= maxQuantity;
  const showProOffer =
    shop && !shop.items.some(item => item.regularPrice != null);
  const visibleItems =
    shop?.items.filter(item => {
      const display = CARD_COSMETIC_DISPLAY[item.id];
      return (
        t.has(`items.${cosmeticNameId(item.id)}`) &&
        (view === "backs"
          ? item.kind === "back"
          : item.kind !== "back" &&
            display?.kind === item.kind &&
            (display.tier === view || (!display.tier && view !== "special")))
      );
    }) ?? [];
  const products = new Map<
    string,
    { family?: CardCosmeticColorFamily; variants: CosmeticShopItem[] }
  >();
  for (const item of visibleItems) {
    const family = cardCosmeticFinish(item.id)?.family;
    const key = family ? offerGroupKey(item.id, family) : item.id;
    const group = products.get(key);
    if (group) group.variants.push(item);
    else products.set(key, { family, variants: [item] });
  }

  const offers = Array.from(products, ([key, { family, variants }]) => {
    const sortedVariants = [...variants].sort(
      (a, b) =>
        CARD_COSMETIC_COLOR_ORDER.indexOf(offerColor(a) ?? "") -
        CARD_COSMETIC_COLOR_ORDER.indexOf(offerColor(b) ?? "")
    );
    const item =
      sortedVariants.find(variant => variant.id === finishes[key]) ??
      sortedVariants[0];
    return { key, family, sortedVariants, item };
  });
  if (view !== "backs") {
    offers.sort(
      (a, b) =>
        Number(Boolean(b.item.saleEndsAt)) -
          Number(Boolean(a.item.saleEndsAt)) || a.item.price - b.item.price
    );
  }

  function offerName(id: string, family?: CardCosmeticColorFamily) {
    const effectName = family
      ? t(`families.${family}`)
      : t(`items.${cosmeticNameId(id)}`);
    const finish = cardCosmeticFinish(id);
    const name =
      !family && finish?.family === "halo"
        ? t("cosmeticWithColor", {
            name: effectName,
            color: t(`colors.${finish.color}`)
          })
        : effectName;
    const rarity = cosmeticLabelRarity(id);
    return rarity ? t("cosmeticWithRarity", { name, rarity }) : name;
  }

  async function purchase() {
    if (!selected || !canPurchase || purchasing.current) return;
    purchasing.current = true;
    setPending(true);
    setFailure(undefined);
    try {
      const db = createClient();
      requestId.current ??= crypto.randomUUID();
      const { data, error } = await db.rpc("buy_card_cosmetic", {
        p_cosmetic_id: selected.id,
        p_expected_price: selected.price,
        p_quantity: units,
        p_request: requestId.current
      });
      if (error) {
        const message = error.message;
        if (
          message === "INSUFFICIENT_KARAS" ||
          message === "TRADE_INSUFFICIENT_KARAS"
        ) {
          setFailure("insufficient");
        } else if (
          message === "COSMETIC_PRICE_CHANGED" ||
          message === "COSMETIC_UNAVAILABLE"
        ) {
          const fresh = await db.rpc("get_card_cosmetic_shop");
          if (fresh.data) {
            const next = fresh.data as CosmeticShopState;
            setShop(next);
            setSelected(
              next.items.find(item => item.id === selected.id) ?? null
            );
            requestId.current = null;
          }
          setFailure(
            message === "COSMETIC_PRICE_CHANGED"
              ? "priceChanged"
              : "purchaseFailed"
          );
        } else {
          setFailure("purchaseFailed");
        }
        return;
      }
      setShop(data as CosmeticShopState);
      setPurchaseResult({ id: selected.id, quantity: units });
      setSelected(null);
      invalidatePlayerSnapshots(["balance", "profile"]);
    } catch {
      setFailure("purchaseFailed");
    } finally {
      purchasing.current = false;
      setPending(false);
    }
  }

  async function chooseInvocationBack(id: string | null) {
    if (purchasing.current) return;
    purchasing.current = true;
    setPending(true);
    setBackFeedback(undefined);
    try {
      const data = await setInvocationCardBack(id);
      if (!data) {
        setBackFeedback("failed");
      } else {
        setShop(data);
        setBackFeedback("saved");
      }
    } catch {
      setBackFeedback("failed");
    } finally {
      purchasing.current = false;
      setPending(false);
    }
  }

  function changeQuantity(value: string) {
    if (!/^\d{0,10}$/.test(value)) return;
    setQuantity(value);
    setFailure(undefined);
    requestId.current = null;
  }

  return (
    <>
      <Topbar view="shop" account={account} name={name} karas={shop?.balance} />
      <main id="main-content" className="yk-cosmetic-shop">
        <header className="yk-cosmetic-shop-hero">
          <div className="yk-cosmetic-shop-intro">
            <h1 className="yk-title">{t("title")}</h1>
            <p>{t("description")}</p>
            <Link
              href="/collection"
              className="yk-button yk-button-secondary yk-cosmetic-collection-link"
            >
              {t("myCollection")}
              <span aria-hidden="true">↗</span>
            </Link>
          </div>
          <div className="yk-cosmetic-shop-hero-art" aria-hidden="true">
            <CardBack cosmetic="violet_mist" />
            <CardBack cosmetic="midnight_sakura" />
          </div>
        </header>

        {showProOffer && (
          <div className="yk-cosmetic-pro-offer">
            <p>
              {t.rich("proOffer", {
                discount: chunks => <strong>{chunks}</strong>
              })}
            </p>
            <Link href="/premium" className="yk-button yk-button-secondary">
              {t("discoverPro")}
            </Link>
          </div>
        )}

        <section aria-labelledby="shop-card-cosmetics">
          <div
            className="yk-cosmetic-shop-tiers"
            role="group"
            aria-label={t("tiersLabel")}
          >
            {CARD_COSMETIC_TIERS.map(option => (
              <button
                key={option}
                type="button"
                data-tier={option}
                aria-pressed={view === option}
                aria-label={t(`tiers.${option}`)}
                aria-describedby={
                  option === "special" ? "shop-special-tier-detail" : undefined
                }
                aria-controls="shop-section-results"
                onClick={() => setView(option)}
              >
                <span className="yk-cosmetic-tier-icon" aria-hidden="true" />
                <span className="yk-cosmetic-tier-name">
                  <strong>{t(`tiers.${option}`)}</strong>
                  {option === "special" && (
                    <small id="shop-special-tier-detail">
                      {t("specialTierDetail")}
                    </small>
                  )}
                </span>
              </button>
            ))}
            <button
              type="button"
              data-tier="backs"
              aria-pressed={view === "backs"}
              aria-label={t("kinds.back")}
              aria-describedby="shop-backs-tier-detail"
              aria-controls="shop-section-results"
              onClick={() => setView("backs")}
            >
              <span className="yk-cosmetic-tier-icon" aria-hidden="true" />
              <span className="yk-cosmetic-tier-name">
                <strong>{t("kinds.back")}</strong>
                <small id="shop-backs-tier-detail">
                  {t("backsTierDetail")}
                </small>
              </span>
            </button>
          </div>
          <div
            id="shop-section-results"
            className="yk-cosmetic-shop-results"
            data-view={view}
          >
            <div className="yk-cosmetic-shop-heading">
              <h2 id="shop-card-cosmetics">
                {view === "backs" ? t("kinds.back") : t(`tierHeadings.${view}`)}
              </h2>
            </div>
            {purchaseResult && (
              <p className="yk-cosmetic-shop-success" role="status">
                {CARD_COSMETIC_DISPLAY[purchaseResult.id]?.kind === "back"
                  ? t("backPurchaseSuccess", {
                      name: offerName(purchaseResult.id)
                    })
                  : t("purchaseSuccess", {
                      name: offerName(purchaseResult.id),
                      quantity: purchaseResult.quantity
                    })}
              </p>
            )}
            {view === "backs" && backFeedback && (
              <p className="yk-cosmetic-shop-success" role="status">
                {t(
                  backFeedback === "saved"
                    ? "invocationBackSaved"
                    : "invocationBackFailed"
                )}
              </p>
            )}
            {!selected && failure && <p role="alert">{t(failure)}</p>}
            {shop && (offers.length > 0 || view === "backs") ? (
              <ul className="yk-cosmetic-shop-grid">
                {view === "backs" && (
                  <li
                    className="yk-cosmetic-offer"
                    data-kind="back"
                    data-tone="backs"
                  >
                    <div className="yk-cosmetic-offer-art">
                      <div
                        className="yk-cosmetic-preview-card"
                        aria-hidden="true"
                      >
                        <CardBack />
                      </div>
                    </div>
                    <div className="yk-cosmetic-offer-body">
                      <h3>{t("defaultInvocationBack")}</h3>
                      <Button
                        variant="secondary"
                        onClick={() =>
                          setBackPreview({ name: t("defaultInvocationBack") })
                        }
                      >
                        {t("previewInInvocation")}
                      </Button>
                      <div className="yk-cosmetic-offer-actions">
                        <Button
                          disabled={pending || !shop.invocationBack}
                          onClick={() => void chooseInvocationBack(null)}
                        >
                          {t(
                            shop.invocationBack
                              ? "useInvocationBack"
                              : "activeInvocationBack"
                          )}
                        </Button>
                      </div>
                    </div>
                  </li>
                )}
                {offers.map(({ key, family, sortedVariants, item }) => {
                  const color = offerColor(item);
                  const title = offerName(item.id, family);
                  const canAfford = shop.balance >= item.price;
                  const ownedBack = item.kind === "back" && item.quantity > 0;
                  const activeBack = shop.invocationBack === item.id;
                  const eligibility =
                    item.kind === "back"
                      ? undefined
                      : cardCosmeticEligibility(item.id);
                  const eligibilityId = eligibility
                    ? `shop-${key}-eligibility`
                    : undefined;
                  const display = CARD_COSMETIC_DISPLAY[item.id];
                  return (
                    <li
                      key={key}
                      id={cosmeticOfferAnchor(item.id)}
                      className="yk-cosmetic-offer"
                      data-kind={item.kind}
                      data-tone={display?.showcaseScene ?? view}
                    >
                      <div className="yk-cosmetic-offer-art">
                        <CosmeticCardPreview item={item} tier={view} />
                      </div>
                      <div className="yk-cosmetic-offer-body">
                        <h3>{title}</h3>
                        {item.saleEndsAt && (
                          <CosmeticSaleCountdown
                            endsAt={item.saleEndsAt}
                            onExpire={expireSales}
                          />
                        )}
                        {eligibility && (
                          <p
                            className={
                              eligibility === "ssrEligibility" ||
                              eligibility === "lrEligibility"
                                ? "sr-only"
                                : "yk-cosmetic-eligibility"
                            }
                            id={eligibilityId}
                          >
                            {t(eligibility)}
                          </p>
                        )}
                        {family && color && (
                          <div className="yk-cosmetic-options">
                            <div
                              className="yk-cosmetic-swatch-row"
                              role="group"
                              aria-label={t("chooseColor", { name: title })}
                            >
                              {sortedVariants.map(variant => {
                                const variantColor = offerColor(variant);
                                if (!variantColor) return null;
                                const label = t(`colors.${variantColor}`);
                                return (
                                  <Button
                                    key={variant.id}
                                    variant={
                                      item.id === variant.id
                                        ? "primary"
                                        : "secondary"
                                    }
                                    className="yk-cosmetic-swatch"
                                    data-color={variantColor}
                                    aria-label={label}
                                    title={label}
                                    aria-pressed={item.id === variant.id}
                                    onClick={event => {
                                      replayCardCosmeticColor(
                                        event.currentTarget
                                          .closest(".yk-cosmetic-offer")
                                          ?.querySelector(
                                            ".yk-cosmetic-offer-art"
                                          ),
                                        family
                                      );
                                      setFinishes(current => ({
                                        ...current,
                                        [key]: variant.id
                                      }));
                                    }}
                                  >
                                    <span aria-hidden="true" />
                                  </Button>
                                );
                              })}
                            </div>
                            <p
                              className="yk-cosmetic-selected-color"
                              aria-live="polite"
                            >
                              {t(`colors.${color}`)}
                            </p>
                          </div>
                        )}
                        {item.kind !== "back" && item.quantity > 0 && (
                          <p className="yk-cosmetic-offer-owned">
                            {t("copiesOwned", {
                              quantity: item.quantity,
                              available: item.available
                            })}
                          </p>
                        )}
                        <div className="yk-cosmetic-offer-links">
                          {item.kind === "back" ? (
                            <Button
                              variant="secondary"
                              onClick={() =>
                                setBackPreview({ id: item.id, name: title })
                              }
                            >
                              {t("previewInInvocation")}
                            </Button>
                          ) : (
                            <>
                              <Button
                                variant="secondary"
                                aria-haspopup="dialog"
                                onClick={() =>
                                  setCompatibility({ id: item.id, name: title })
                                }
                              >
                                {t("viewCompatibleCards")}
                              </Button>
                              {item.quantity > 0 && item.available === 0 && (
                                <Link
                                  className="yk-button yk-button-secondary"
                                  href={cosmeticCollectionHref({
                                    id: item.id,
                                    equippedOnly: true
                                  })}
                                >
                                  {t("viewEquippedCards")}
                                </Link>
                              )}
                            </>
                          )}
                        </div>
                        <div className="yk-cosmetic-offer-actions">
                          {ownedBack ? (
                            <Button
                              disabled={pending || activeBack}
                              onClick={() => void chooseInvocationBack(item.id)}
                            >
                              {t(
                                activeBack
                                  ? "activeInvocationBack"
                                  : "useInvocationBack"
                              )}
                            </Button>
                          ) : (
                            <>
                              <CosmeticPrice
                                price={item.price}
                                regularPrice={item.regularPrice}
                              />
                              <Button
                                variant="primary"
                                className="yk-cosmetic-buy"
                                disabled={pending || !canAfford}
                                aria-describedby={eligibilityId}
                                aria-label={
                                  !canAfford
                                    ? t("insufficient")
                                    : t("buyItem", {
                                        name: offerName(item.id)
                                      })
                                }
                                onClick={() => {
                                  setFailure(undefined);
                                  setPurchaseResult(undefined);
                                  setSelected(item);
                                  changeQuantity("1");
                                }}
                              >
                                {!canAfford ? t("insufficientShort") : t("buy")}
                              </Button>
                            </>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : shop ? (
              <p className="yk-cosmetic-shop-empty" role="status">
                {t("emptyCategory")}
              </p>
            ) : (
              <p role="alert">{t("loadFailed")}</p>
            )}
          </div>
        </section>
        <Modal
          open={compatibility !== null}
          title={t("compatibleCollectionFilter", {
            name: compatibility?.name ?? ""
          })}
          onClose={() => setCompatibility(null)}
          className="yk-friend-collection-modal yk-friend-card-grid-modal yk-cosmetic-compatible-modal"
        >
          {compatibility && (
            <CompatibleCardList
              key={compatibility.id}
              cosmeticId={compatibility.id}
            />
          )}
        </Modal>
        <Modal
          open={selected !== null}
          title={t("confirmTitle")}
          onClose={() => {
            if (!purchasing.current) {
              setSelected(null);
              setFailure(undefined);
            }
          }}
        >
          {selected && shop && (
            <div className="yk-cosmetic-checkout">
              <div className="yk-cosmetic-checkout-product">
                <CosmeticCardPreview item={selected} tier={view} />
                <div>
                  <h3>{offerName(selected.id)}</h3>
                  {selectedEligibility && (
                    <p
                      className="yk-cosmetic-eligibility"
                      id="shop-checkout-eligibility"
                    >
                      {t(selectedEligibility)}
                    </p>
                  )}
                </div>
              </div>
              {selected.kind !== "back" && (
                <div className="yk-cosmetic-quantity">
                  <div>
                    <label htmlFor="shop-cosmetic-quantity">
                      {t("quantity")}
                    </label>
                    <p>{t("copiesPerCard")}</p>
                  </div>
                  <div className="yk-cosmetic-quantity-controls">
                    <Button
                      variant="secondary"
                      aria-label={t("lessCopies")}
                      disabled={pending || units <= 1}
                      onClick={() => changeQuantity(String(units - 1))}
                    >
                      −
                    </Button>
                    <input
                      id="shop-cosmetic-quantity"
                      type="text"
                      inputMode="numeric"
                      value={quantity}
                      disabled={pending}
                      onChange={event => changeQuantity(event.target.value)}
                    />
                    <Button
                      variant="secondary"
                      aria-label={t("moreCopies")}
                      disabled={pending || units >= maxQuantity}
                      onClick={() => changeQuantity(String(units + 1))}
                    >
                      +
                    </Button>
                  </div>
                </div>
              )}
              <dl>
                <div>
                  <dt>{t("unitPrice")}</dt>
                  <dd>
                    <CosmeticPrice
                      price={selected.price}
                      regularPrice={selected.regularPrice}
                    />
                  </dd>
                </div>
                {canPurchase && (
                  <>
                    <div>
                      <dt>{t("total")}</dt>
                      <dd aria-live="polite">
                        <Karas amount={selected.price * units} />
                      </dd>
                    </div>
                    <div>
                      <dt>{t("remaining")}</dt>
                      <dd>
                        {t("karasAmount", {
                          amount: format.number(
                            shop.balance - selected.price * units
                          )
                        })}
                      </dd>
                    </div>
                  </>
                )}
              </dl>
              {(failure || units > maxQuantity) && (
                <p className="text-danger" role="alert">
                  {t(failure ?? "insufficient")}
                </p>
              )}
              <Button
                variant="primary"
                disabled={pending || !canPurchase}
                aria-describedby={
                  selectedEligibility ? "shop-checkout-eligibility" : undefined
                }
                onClick={() => void purchase()}
              >
                {t(pending ? "purchasing" : "confirm")}
              </Button>
            </div>
          )}
        </Modal>
        <Modal
          open={backPreview !== null}
          title={t("previewInInvocation")}
          onClose={() => setBackPreview(null)}
        >
          {backPreview && (
            <CardBackInvocationPreview
              id={backPreview.id}
              name={backPreview.name}
            />
          )}
        </Modal>
      </main>
    </>
  );
}
