"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { CardShell } from "@/components/card-shell";
import { ChristmasCommunityTree } from "@/components/christmas-community-tree";
import { EventBannerCountdown } from "@/components/event-banner";
import { YokaiCard } from "@/components/yokai-card";
import { Button, Karas, Modal } from "@/components/ui";
import {
  cardCosmeticPreviewLoadout,
  cosmeticLabelRarity,
  cosmeticNameId
} from "@/lib/ui/card-cosmetics";
import data from "@/data/christmas-cards.json";
import type { Card } from "@/lib/data/cards";
import {
  christmasAction,
  christmasBackUrl,
  christmasPacksUrl,
  christmasPreview,
  useChristmasEvent,
  type ChristmasReward
} from "@/lib/data/christmas-event";
import {
  CHRISTMAS_BOOSTER_FILTER,
  CHRISTMAS_BOOSTER_IMAGE
} from "@/lib/ui/booster-opening-document";
import "@/styles/blackout-shop.css";
import "@/styles/christmas.css";

const cards = data as Card[];
function AdventRewardArt({ reward }: { reward: ChristmasReward }) {
  if (reward.kind === "karas") {
    return <span className="yk-karas-gem yk-advent-reward-karas" />;
  }
  if (reward.kind === "cosmetic") {
    const rarity = cosmeticLabelRarity(reward.cosmeticId);
    const card = cards.find(item => item.rarity === rarity) ?? cards[0];
    return (
      <div className="yk-advent-reward-card">
        <YokaiCard
          {...card}
          name={card.name.replace(/ \(Christmas\)$/, "")}
          animated={false}
          cosmetics={cardCosmeticPreviewLoadout(reward.cosmeticId)}
        />
      </div>
    );
  }

  const source =
    reward.kind === "decision"
      ? "/assets/chrome-decision-booster-v1.png"
      : CHRISTMAS_BOOSTER_IMAGE;
  return (
    <div className="yk-advent-reward-packs">
      {Array.from({ length: reward.quantity }, (_, index) => (
        <Image
          key={index}
          src={source}
          alt=""
          width={80}
          height={144}
          style={
            reward.kind === "advent"
              ? { filter: CHRISTMAS_BOOSTER_FILTER }
              : undefined
          }
          unoptimized
        />
      ))}
    </div>
  );
}

const errors: Record<string, string> = {
  INSUFFICIENT_KARAS: "insufficient",
  CHRISTMAS_GIFT_LOCKED: "locked",
  CHRISTMAS_GIFT_UNAVAILABLE: "actionFailed",
  CHRISTMAS_CLOSED: "closed",
  CHRISTMAS_INVALID_AMOUNT: "invalidAmount"
};

function SeasonTime({
  startsAt,
  endsAt
}: {
  startsAt: string;
  endsAt: string;
}) {
  const t = useTranslations("events");
  const x = useTranslations("christmas");
  const [now, setNow] = useState<number>();
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);
  if (!now) return null;
  if (now >= Date.parse(endsAt)) return <p>{x("closed")}</p>;
  const upcoming = now < Date.parse(startsAt);
  return (
    <p>
      {upcoming ? x("startsIn") : t("endsIn")}{" "}
      <EventBannerCountdown end={upcoming ? startsAt : endsAt} now={now} />
    </p>
  );
}

function subscribeToHash(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

export function ChristmasEvent({ tab }: { tab?: string }) {
  const events = useTranslations("events");
  const legacyTreeLink = useSyncExternalStore(
    subscribeToHash,
    () => window.location.hash === "#tree",
    () => false
  );
  const showTree = tab === "tree" || (tab === undefined && legacyTreeLink);
  const t = useTranslations("christmas");
  const shop = useTranslations("cosmeticShop");
  const blackout = useTranslations("blackout");
  const format = useFormatter();
  const { event, setEvent, failed, reload } = useChristmasEvent(
    christmasPreview,
    showTree
  );
  const treeMilestone = showTree
    ? event?.treeMilestonesToReveal?.[0]
    : undefined;
  const [confirmingReward, setConfirmingReward] = useState(false);
  const [rewardNoticeError, setRewardNoticeError] = useState(false);
  const [pending, setPending] = useState("");
  const [packSelection, setPackSelection] = useState(1);
  const maxPackQuantity = event?.active
    ? Math.max(
        0,
        Math.min(
          event.packPurchaseLimit ?? 1,
          Math.floor(event.balance / event.packPrice)
        )
      )
    : 0;
  const packQuantity = Math.min(packSelection, maxPackQuantity);
  const [notice, setNotice] = useState<{
    key: string;
    error: boolean;
    tree: boolean;
  }>();
  const [reveal, setReveal] = useState<{
    day: number;
    reward: ChristmasReward;
  }>();
  const request = useRef<{ key: string; id: string } | null>(null);
  const requestInProgress = useRef(false);
  const number = (value: number) => format.number(value);

  function rewardLabel(reward: ChristmasReward) {
    if (reward.kind === "cosmetic") {
      const name = shop(`items.${cosmeticNameId(reward.cosmeticId)}`);
      const rarity = cosmeticLabelRarity(reward.cosmeticId) ?? "";
      return reward.cosmeticId === "frame_halo_red_lr"
        ? t("rewardColoredEffect", { name, rarity, color: shop("colors.red") })
        : t("rewardEffect", { name, rarity });
    }
    if (reward.kind === "advent") return t("rewardAdvent");
    if (reward.kind === "karas")
      return t("walletAmount", { amount: number(reward.quantity) });
    return t(reward.kind === "regular" ? "rewardRegular" : "rewardDecision", {
      count: reward.quantity
    });
  }

  async function act(action: Parameters<typeof christmasAction>[0], value = 0) {
    if (requestInProgress.current) return false;
    const key = `${action}:${value}`;
    const tree = action === "donate";
    if (request.current?.key !== key)
      request.current = { key, id: crypto.randomUUID() };
    requestInProgress.current = true;
    setPending(key);
    setNotice(undefined);
    try {
      const updated = await christmasAction(action, value, request.current.id);
      setEvent(updated);
      request.current = null;
      if (action === "gift") {
        const reward = updated.gifts.find(gift => gift.day === value)?.reward;
        if (reward) setReveal({ day: value, reward });
      } else {
        setNotice({
          key: tree ? "donationDone" : "packReady",
          error: false,
          tree
        });
      }
      if (action === "buy") setPackSelection(1);
      if (action === "donate") void reload();
      return true;
    } catch (error) {
      const code = error instanceof Error ? error.message : "";
      const message = errors[code];
      if (message) request.current = null;
      setNotice({ key: message ?? "actionFailed", error: true, tree });
      void reload();
      return false;
    } finally {
      requestInProgress.current = false;
      setPending("");
    }
  }

  async function dismissTreeReward() {
    if (treeMilestone === undefined || confirmingReward) return;
    setConfirmingReward(true);
    setRewardNoticeError(false);
    setRewardNoticeError(!(await reload(undefined, treeMilestone)));
    setConfirmingReward(false);
  }

  const treeReward: ChristmasReward | undefined =
    treeMilestone === undefined
      ? undefined
      : treeMilestone === 25
        ? { kind: "cosmetic", quantity: 1, cosmeticId: "showcase_frost_ssr" }
        : {
            kind: treeMilestone === 100 ? "advent" : "regular",
            quantity: 1,
            cosmeticId: null
          };
  const displayReward = reveal?.reward ?? treeReward;
  const treeRewardLabel =
    treeMilestone === 100
      ? t("tree.milestoneLR")
      : treeMilestone === 75
        ? t("tree.milestoneDoubleSSR")
        : treeMilestone === 50
          ? t("tree.milestoneSSR")
          : undefined;
  const revealedTitle = reveal
    ? t("giftTitle", { day: reveal.day })
    : treeMilestone !== undefined
      ? t("tree.milestoneReached", {
          progress: format.number(treeMilestone / 100, { style: "percent" })
        })
      : t("adventTitle");

  return (
    <main id="main-content" className="yk-christmas">
      <Link href="/events" className="yk-christmas-event-link">
        <span aria-hidden="true">← </span>
        {events("all")}
      </Link>
      <header className="yk-christmas-heading">
        <h1 className="yk-title">{t("title")}</h1>
        {event && (
          <p>
            {format.dateTimeRange(
              new Date(event.startsAt),
              new Date(Date.parse(event.endsAt) - 1),
              {
                day: "numeric",
                month: "long",
                timeZone: "Europe/Paris"
              }
            )}
          </p>
        )}
      </header>
      <nav className="yk-christmas-tabs" aria-label={t("title")}>
        <Link
          href="/events/christmas?tab=packs"
          scroll={false}
          aria-current={showTree ? undefined : "page"}
        >
          {t("packsTab")}
        </Link>
        <Link
          href="/events/christmas?tab=tree"
          scroll={false}
          aria-current={showTree ? "page" : undefined}
        >
          {t("treeTitle")}
        </Link>
      </nav>

      {showTree ? (
        <ChristmasCommunityTree
          event={event}
          failed={failed}
          pending={!!pending}
          notice={notice?.tree ? notice : undefined}
          onAction={act}
        />
      ) : (
        <>
          <div className="yk-blackout-layout yk-christmas-market">
            <section
              className="yk-blackout-storefront"
              aria-labelledby="christmas-shop-title"
            >
              <div className="yk-blackout-store-art" aria-hidden="true">
                <Image
                  src={CHRISTMAS_BOOSTER_IMAGE}
                  alt=""
                  width={345}
                  height={540}
                  style={{ filter: CHRISTMAS_BOOSTER_FILTER }}
                  loading="eager"
                  unoptimized
                />
              </div>
              <div className="yk-blackout-store-info">
                <h2 id="christmas-shop-title">{t("packTitle")}</h2>
                {event ? (
                  <div className="yk-blackout-shop">
                    <div className="yk-blackout-price">
                      <Karas amount={event.packPrice} />{" "}
                      <span>{t("perPack")}</span>
                    </div>
                    <dl className="yk-blackout-shop-status" aria-live="polite">
                      <div>
                        <dt>{t("packsAvailable")}</dt>
                        <dd>{number(event.packs.length)}</dd>
                      </div>
                      <div>
                        <dt>{t("balance")}</dt>
                        <dd>
                          <Karas amount={event.balance} />
                        </dd>
                      </div>
                    </dl>
                    <SeasonTime
                      startsAt={event.startsAt}
                      endsAt={event.endsAt}
                    />
                    <div className="yk-blackout-purchase-row">
                      <div
                        className="yk-blackout-quantity"
                        role="group"
                        aria-label={blackout("quantity")}
                      >
                        <button
                          type="button"
                          aria-label={blackout("decreaseQuantity")}
                          disabled={packQuantity <= 1 || !!pending || failed}
                          onClick={() => setPackSelection(packQuantity - 1)}
                        >
                          −
                        </button>
                        <output aria-label={blackout("quantity")}>
                          {number(packQuantity)}
                        </output>
                        <button
                          type="button"
                          aria-label={blackout("increaseQuantity")}
                          disabled={
                            packQuantity >= maxPackQuantity ||
                            !!pending ||
                            failed
                          }
                          onClick={() => setPackSelection(packQuantity + 1)}
                        >
                          +
                        </button>
                      </div>
                      <Button
                        className="yk-blackout-buy"
                        disabled={packQuantity === 0 || !!pending || failed}
                        onClick={() => void act("buy", packQuantity)}
                      >
                        {pending.startsWith("buy:")
                          ? blackout("purchasing")
                          : !event.active
                            ? blackout("shopClosed")
                            : packQuantity === 0
                              ? blackout("notEnoughKaras")
                              : t("buyPacks", {
                                  quantity: packQuantity,
                                  total: packQuantity * event.packPrice
                                })}
                      </Button>
                    </div>
                    <Link
                      href={christmasPacksUrl}
                      className="yk-blackout-open-link"
                    >
                      {t("openMyPacks")} <span aria-hidden="true">↗</span>
                    </Link>
                  </div>
                ) : (
                  <p className="yk-christmas-message" role="status">
                    {t(failed ? "unavailable" : "loading")}
                  </p>
                )}
                <p
                  className="yk-christmas-message"
                  role="status"
                  data-error={(!notice?.tree && notice?.error) || undefined}
                >
                  {notice && !notice.tree && t(notice.key)}
                </p>
              </div>
            </section>
            <h2 id="christmas-cards-title">{t("roster")}</h2>
            <section
              className="yk-blackout-roster"
              aria-labelledby="christmas-cards-title"
            >
              <ul>
                {cards.map(card => (
                  <li key={card.id}>
                    <CardShell>
                      <YokaiCard
                        {...card}
                        name={card.name.replace(/ \(Christmas\)$/, "")}
                      />
                    </CardShell>
                  </li>
                ))}
              </ul>
            </section>
          </div>
          <section
            className="yk-christmas-panel"
            id="advent"
            aria-labelledby="advent-title"
          >
            <h2 id="advent-title">{t("adventTitle")}</h2>
            <p>{t("adventDescription")}</p>
            <ol className="yk-christmas-advent">
              {Array.from({ length: 15 }, (_, index) => {
                const day = index + 1;
                const gift = event?.gifts.find(item => item.day === day);
                const unlocked = day <= (event?.day ?? 0);
                const claimed = !!gift?.claimed;
                const reward = claimed ? gift?.reward : undefined;
                const canClaim = !!event?.active && unlocked && !claimed;
                return (
                  <li
                    key={day}
                    data-final={day === 15 || undefined}
                    data-state={
                      claimed ? "claimed" : canClaim ? "available" : "locked"
                    }
                  >
                    <button
                      type="button"
                      disabled={!!pending || (!canClaim && !reward)}
                      onClick={() => {
                        if (reward) setReveal({ day, reward });
                        else void act("gift", day);
                      }}
                    >
                      <span className="sr-only">{t("day", { day })}</span>
                      <span className="yk-advent-door-top" aria-hidden="true">
                        <strong className="yk-advent-door-number">
                          {String(day).padStart(2, "0")}
                        </strong>
                        <span className="yk-advent-door-seal" />
                      </span>
                      {reward && (
                        <span className="yk-advent-door-reward">
                          {rewardLabel(reward)}
                        </span>
                      )}
                      <small>
                        {t(
                          reward
                            ? "viewGift"
                            : claimed
                              ? "claimed"
                              : canClaim
                                ? "claim"
                                : "locked"
                        )}
                      </small>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
          <section
            className="yk-christmas-back"
            aria-labelledby="christmas-back-title"
          >
            <Image
              src="/assets/events/christmas/card-back.webp"
              alt=""
              width={108}
              height={151}
              unoptimized
            />
            <div>
              <h2 id="christmas-back-title">{t("backTitle")}</h2>
              <p>{t("backDescription")}</p>
              <Link
                href={christmasBackUrl}
                className="yk-christmas-button"
                data-variant="secondary"
              >
                {t("shopLink", { price: number(2500) })}
              </Link>
            </div>
          </section>
        </>
      )}
      <Modal
        open={!!displayReward}
        onClose={() => {
          if (reveal) setReveal(undefined);
          else void dismissTreeReward();
        }}
        title={revealedTitle}
        className={
          treeReward && !reveal
            ? "yk-advent-reveal yk-tree-reward-reveal"
            : "yk-advent-reveal"
        }
      >
        {displayReward && (
          <div className="yk-advent-reveal-content" key={revealedTitle}>
            <div className="yk-advent-reveal-art" aria-hidden="true">
              <span className="yk-advent-reveal-glow" />
              <div className="yk-advent-reveal-visual">
                <AdventRewardArt reward={displayReward} />
              </div>
              <span className="yk-advent-reveal-flap" data-side="left" />
              <span className="yk-advent-reveal-flap" data-side="right" />
            </div>
            <div className="yk-advent-reveal-result">
              <p>
                {treeRewardLabel && !reveal
                  ? treeRewardLabel
                  : rewardLabel(displayReward)}
              </p>
              <small>
                {t(
                  displayReward.kind === "cosmetic"
                    ? "effectAdded"
                    : displayReward.kind === "karas"
                      ? "karasAdded"
                      : "packAdded"
                )}
              </small>
              {rewardNoticeError && !reveal && (
                <small role="alert">{t("tree.rewardConfirmFailed")}</small>
              )}
              <button
                type="button"
                className="yk-christmas-button"
                disabled={!reveal && confirmingReward}
                onClick={() => {
                  if (reveal) setReveal(undefined);
                  else void dismissTreeReward();
                }}
              >
                {t("continue")}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </main>
  );
}
