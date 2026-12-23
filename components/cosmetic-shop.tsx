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
import { CardBack, YokaiCard } from "@/components/yokai-card";
import { CardBackInvocationPreview } from "@/components/card-back-invocation-preview";
import { CompatibleCardList } from "@/components/compatible-card-list";
import {
  EventBannerClockIcon,
  EventBannerCountdown
} from "@/components/event-banner";
import { Topbar } from "@/components/topbar";
import { Button, Karas, Modal } from "@/components/ui";
import { invalidatePlayerSnapshots } from "@/lib/data/cards";
import { christmasTreeUrl } from "@/lib/data/christmas-event";
import {
  CARD_COSMETIC_DISPLAY,
  CARD_COSMETIC_COLOR_ORDER,
  CARD_COSMETIC_TIERS,
  cardCosmeticEligibility,
  cardCosmeticFinish,
  cosmeticCollectionHref,
  cosmeticLabelRarity,
  cosmeticNameId,
  cosmeticOfferAnchor,
  replayCardCosmeticColor,
  type CardCosmeticColorFamily,
  type CardCosmeticShop,
  type CardCosmeticTier
} from "@/lib/ui/card-cosmetics";
import { getCardCosmeticPreview } from "@/lib/ui/card-cosmetic-preview";
import { createClient } from "@/utils/supabase/client";

export type CosmeticShopState = CardCosmeticShop;
type CosmeticShopItem = CardCosmeticShop["items"][number];
type ShopView = CardCosmeticTier | "backs";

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
  return (
    <div className="yk-cosmetic-preview-card" aria-hidden="true">
      {item.kind === "back" ? (
        <CardBack cosmetic={item.id} />
      ) : (
        <YokaiCard
          {...getCardCosmeticPreview(item.id, tier)}
          animated={false}
          christmasMotion="full"
        />
      )}
    </div>
  );
});
type Notice =
  | "insufficient"
  | "priceChanged"
  | "purchaseFailed"
  | "treeGiftUnavailable"
  | "treeGiftFailed";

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
  offerId,
  treeGiftOffers
}: {
  account: ReactNode;
  name?: string;
  initial: CosmeticShopState | null;
  offerId?: string;
  treeGiftOffers?: string[];
}) {
  const t = useTranslations("cosmeticShop");
  const treeGift = treeGiftOffers !== undefined;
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
  // A login reward can change inventory or the active back while this page is open.
  const [lastInitial, setLastInitial] = useState(initial);
  if (lastInitial !== initial) {
    setLastInitial(initial);
    setShop(initial);
  }
  const [selected, setSelected] = useState<CosmeticShopItem | null>(null);
  const expireSales = useCallback((endsAt: string) => {
    setShop(
      current =>
        current && {
          ...current,
          items: current.items.flatMap(item => {
            if (item.saleEndsAt !== endsAt) return [item];
            if (item.kind === "back" && item.quantity > 0) {
              return [{ ...item, saleEndsAt: undefined }];
            }
            return [];
          })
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
  const canPurchase = treeGift
    ? !!selected && !purchaseResult && treeGiftOffers.includes(selected.id)
    : Number.isInteger(units) && units > 0 && units <= maxQuantity;
  const showProOffer =
    shop && !shop.items.some(item => item.regularPrice != null);
  const visibleItems =
    shop?.items.filter(item => {
      const display = CARD_COSMETIC_DISPLAY[item.id];
      return (
        (!treeGift || (!purchaseResult && treeGiftOffers.includes(item.id))) &&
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

  const listedOffers =
    view === "backs" && !treeGift
      ? [
          ...offers.filter(({ item }) => item.saleEndsAt),
          "default" as const,
          ...offers.filter(({ item }) => !item.saleEndsAt)
        ]
      : offers;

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
      const { data, error } = treeGift
        ? await db.rpc("claim_christmas_tree_shop_gift", {
            p_cosmetic_id: selected.id
          })
        : await db.rpc("buy_card_cosmetic", {
            p_cosmetic_id: selected.id,
            p_expected_price: selected.price,
            p_quantity: units,
            p_request: (requestId.current ??= crypto.randomUUID())
          });
      if (error) {
        const message = error.message;
        if (treeGift) {
          setFailure(
            message === "CHRISTMAS_TREE_GIFT_ALREADY_CLAIMED" ||
              message === "CHRISTMAS_TREE_LOCKED"
              ? "treeGiftUnavailable"
              : "treeGiftFailed"
          );
        } else if (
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
      setPurchaseResult({ id: selected.id, quantity: treeGift ? 1 : units });
      setSelected(null);
      invalidatePlayerSnapshots(["balance", "profile"]);
    } catch {
      setFailure(treeGift ? "treeGiftFailed" : "purchaseFailed");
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
            <h1 className="yk-title">
              {t(treeGift ? "treeGiftTitle" : "title")}
            </h1>
            <p>{t(treeGift ? "treeGiftDescription" : "description")}</p>
            <Link
              href={treeGift ? christmasTreeUrl : "/collection"}
              className="yk-button yk-button-secondary yk-cosmetic-collection-link"
            >
              {t(treeGift ? "treeGiftBack" : "myCollection")}
              <span aria-hidden="true">↗</span>
            </Link>
          </div>
          <div className="yk-cosmetic-shop-hero-art" aria-hidden="true">
            <CardBack cosmetic="violet_mist" />
            <CardBack cosmetic="midnight_sakura" />
          </div>
        </header>

        {showProOffer && !treeGift && (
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
                {treeGift
                  ? t("treeGiftSuccess", { name: offerName(purchaseResult.id) })
                  : CARD_COSMETIC_DISPLAY[purchaseResult.id]?.kind === "back"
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
            {shop && listedOffers.length > 0 ? (
              <ul className="yk-cosmetic-shop-grid">
                {listedOffers.map(offer => {
                  if (offer === "default") {
                    return (
                      <li
                        key="default"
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
                              setBackPreview({
                                name: t("defaultInvocationBack")
                              })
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
                    );
                  }
                  const { key, family, sortedVariants, item } = offer;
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
                          {treeGift ? (
                            <Button
                              disabled={pending}
                              aria-label={t("treeGiftChooseItem", {
                                name: offerName(item.id)
                              })}
                              onClick={() => {
                                setFailure(undefined);
                                setSelected(item);
                              }}
                            >
                              {t("treeGiftChoose")}
                            </Button>
                          ) : ownedBack ? (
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
              (!treeGift || !purchaseResult) && (
                <p className="yk-cosmetic-shop-empty" role="status">
                  {t(
                    treeGift && treeGiftOffers.length === 0
                      ? "treeGiftUnavailable"
                      : "emptyCategory"
                  )}
                </p>
              )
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
          title={t(treeGift ? "treeGiftConfirmTitle" : "confirmTitle")}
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
              {!treeGift && selected.kind !== "back" && (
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
              {treeGift ? (
                <p>{t("treeGiftConfirmDescription")}</p>
              ) : (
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
              )}
              {(failure || (!treeGift && units > maxQuantity)) && (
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
                {t(
                  treeGift
                    ? pending
                      ? "treeGiftClaiming"
                      : "treeGiftConfirm"
                    : pending
                      ? "purchasing"
                      : "confirm"
                )}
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
