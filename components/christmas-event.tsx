"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Image from "next/image";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import { CardShell } from "@/components/card-shell";
import { CatalogueCardModal } from "@/components/catalogue-card-modal";
import { ChristmasCommunityTree } from "@/components/christmas-community-tree";
import { ChristmasPackPurchase } from "@/components/christmas-pack-purchase";
import { EventBannerCountdown } from "@/components/event-banner";
import { YokaiCard } from "@/components/yokai-card";
import { Modal } from "@/components/ui";
import {
  CARD_COSMETIC_DISPLAY,
  cosmeticLabelRarity,
  cosmeticNameId
} from "@/lib/ui/card-cosmetics";
import { getCardCosmeticPreview } from "@/lib/ui/card-cosmetic-preview";
import data from "@/data/christmas-cards.json";
import type { Card } from "@/lib/data/cards";
import { createClient } from "@/utils/supabase/client";
import {
  christmasAction,
  christmasBackUrl,
  christmasPacksUrl,
  goldPackUrl,
  christmasPreview,
  verifyChristmasDiscordUrl,
  useChristmasEvent,
  type ChristmasReward
} from "@/lib/data/christmas-event";
import {
  CHRISTMAS_BOOSTER_FILTER,
  CHRISTMAS_BOOSTER_IMAGE,
  GOLD_BOOSTER_IMAGE,
  TREE_SSR_BOOSTER_IMAGE,
  invocationBackImage
} from "@/lib/ui/booster-opening-document";
import "@/styles/blackout-shop.css";
import "@/styles/christmas.css";

const cards = data as Card[];

async function resolveChristmasCardId(card: Card) {
  const { data: row, error } = await createClient()
    .from("cards")
    .select("id")
    .eq("source", "manual")
    .eq("source_id", card.id)
    .eq("event_only", true)
    .eq("rarete_base", card.rarity)
    .maybeSingle();
  if (error) throw new Error("catalogueUi.detailsUnavailable");
  return row?.id ?? null;
}

function AdventRewardArt({
  reward,
  compact = false,
  treeSsr = false
}: {
  reward: ChristmasReward;
  compact?: boolean;
  treeSsr?: boolean;
}) {
  if (reward.kind === "karas") {
    return <span className="yk-karas-gem yk-advent-reward-karas" />;
  }
  if (reward.kind === "back") {
    return (
      <Image
        className="yk-advent-reward-back"
        src={invocationBackImage(reward.cosmeticId)}
        alt=""
        width={100}
        height={140}
        unoptimized
      />
    );
  }
  if (reward.kind === "cosmetic") {
    return (
      <div className="yk-advent-reward-card">
        <YokaiCard
          {...getCardCosmeticPreview(reward.cosmeticId)}
          animated={false}
          christmasMotion={compact ? "grid" : "full"}
        />
      </div>
    );
  }

  const source = treeSsr
    ? TREE_SSR_BOOSTER_IMAGE
    : reward.kind === "decision"
      ? "/assets/chrome-decision-booster-v1.png"
      : reward.kind === "regular_lr"
        ? GOLD_BOOSTER_IMAGE
        : CHRISTMAS_BOOSTER_IMAGE;
  return (
    <div
      className="yk-advent-reward-packs"
      data-stack={reward.quantity > 4 || undefined}
    >
      {Array.from(
        { length: compact ? Math.min(reward.quantity, 3) : reward.quantity },
        (_, index) => (
          <Image
            key={index}
            src={source}
            alt=""
            width={80}
            height={144}
            style={
              reward.kind === "advent" || reward.kind === "christmas"
                ? { filter: CHRISTMAS_BOOSTER_FILTER }
                : undefined
            }
            unoptimized
          />
        )
      )}
    </div>
  );
}

const errors: Record<string, string> = {
  INSUFFICIENT_KARAS: "insufficient",
  CHRISTMAS_GIFT_LOCKED: "locked",
  CHRISTMAS_GIFT_UNAVAILABLE: "actionFailed",
  CHRISTMAS_CLOSED: "closed",
  CHRISTMAS_INVALID_AMOUNT: "invalidAmount",
  CHRISTMAS_DAILY_LIMIT: "purchaseLimitReached"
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

function AdventDoorCountdown({ opensAt }: { opensAt: string }) {
  const t = useTranslations("christmas");
  const [now, setNow] = useState<number>();
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <span className="yk-advent-door-countdown">
      <span>{t("doorOpensIn")}</span>
      <EventBannerCountdown end={opensAt} now={now} />
    </span>
  );
}

function adventDate(startsAt: number, day: number) {
  const date = new Date(startsAt);
  // The event starts at 20:00 in Paris, so its opening date is also its UTC date.
  date.setUTCDate(date.getUTCDate() + day - 1);
  return date;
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
  const catalogue = useTranslations("catalogueUi");
  const shop = useTranslations("cosmeticShop");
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
  const [selectedCard, setSelectedCard] = useState<Card | null>(null);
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
    if (reward.kind === "back")
      return shop(`items.${cosmeticNameId(reward.cosmeticId)}`);
    if (reward.kind === "cosmetic") {
      const name = shop(`items.${cosmeticNameId(reward.cosmeticId)}`);
      const rarity =
        cosmeticLabelRarity(reward.cosmeticId) ??
        CARD_COSMETIC_DISPLAY[reward.cosmeticId]?.tier?.toUpperCase();
      if (!rarity) return name;
      return reward.cosmeticId === "frame_halo_red_lr"
        ? t("rewardColoredEffect", { name, rarity, color: shop("colors.red") })
        : t("rewardEffect", { name, rarity });
    }
    if (reward.kind === "advent") return t("rewardAdvent");
    if (reward.kind === "christmas")
      return t("rewardChristmas", { count: reward.quantity });
    if (reward.kind === "regular_lr") return t("rewardRegularLr");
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
  const adventStartsAt = Date.parse(event?.startsAt ?? "");
  const hasAdventDates = Number.isFinite(adventStartsAt);
  const adventDoorCount = event?.gifts.length ?? 15;
  const firstUnclaimedDay = event?.gifts.find(gift => !gift.claimed)?.day;
  const revealedTitle = reveal
    ? hasAdventDates
      ? t("giftDateTitle", {
          date: format.dateTime(adventDate(adventStartsAt, reveal.day), {
            day: "numeric",
            month: "long",
            timeZone: "UTC"
          })
        })
      : t("giftTitle", { day: reveal.day })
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
          <div className="yk-christmas-schedule">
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
            <SeasonTime startsAt={event.startsAt} endsAt={event.endsAt} />
          </div>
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
                    <div className="yk-christmas-shop-meta">
                      <p aria-live="polite">
                        {t("reserve", { count: event.packs.length })}
                      </p>
                    </div>
                    <ChristmasPackPurchase
                      event={event}
                      showSeasonEnd={false}
                      disabled={!!pending || failed}
                      purchasing={pending.startsWith("buy:")}
                      onBuy={quantity => act("buy", quantity)}
                    />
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
                    <button
                      className="yk-catalogue-card"
                      type="button"
                      aria-haspopup="dialog"
                      aria-label={catalogue("viewCard", {
                        name: card.name,
                        rarity: card.rarity
                      })}
                      onClick={() => setSelectedCard(card)}
                    >
                      <CardShell interactive={false}>
                        <YokaiCard {...card} />
                      </CardShell>
                    </button>
                  </li>
                ))}
              </ul>
              <CatalogueCardModal
                selected={selectedCard}
                onClose={() => setSelectedCard(null)}
                resolveCardId={resolveChristmasCardId}
                className="yk-christmas-card-detail"
              />
            </section>
          </div>
          <section
            className="yk-christmas-panel"
            id="advent"
            aria-labelledby="advent-title"
          >
            <h2 id="advent-title">{t("adventTitle")}</h2>
            <p>{t("adventDescription", { count: adventDoorCount })}</p>
            <ol className="yk-christmas-advent">
              {Array.from({ length: adventDoorCount }, (_, index) => {
                const day = index + 1;
                const gift = event?.gifts.find(item => item.day === day);
                const unlocked = day <= (event?.day ?? 0);
                const claimed = !!gift?.claimed;
                const reward = claimed ? gift?.reward : undefined;
                const verifyDiscord =
                  !!event?.active &&
                  unlocked &&
                  !claimed &&
                  day === adventDoorCount &&
                  event.discordVerified === false;
                const canClaim =
                  !!event?.active && unlocked && !claimed && !verifyDiscord;
                const opensAt =
                  event && day === firstUnclaimedDay && day === event.day + 1
                    ? event.nextResetAt
                    : null;
                const date = hasAdventDates
                  ? adventDate(adventStartsAt, day)
                  : null;
                return (
                  <li
                    key={day}
                    data-final={day === adventDoorCount || undefined}
                    data-next={!!opensAt || undefined}
                    data-state={
                      claimed ? "claimed" : canClaim ? "available" : "locked"
                    }
                  >
                    <button
                      type="button"
                      disabled={
                        !!pending || (!canClaim && !reward && !verifyDiscord)
                      }
                      onClick={() => {
                        if (reward) setReveal({ day, reward });
                        else if (verifyDiscord)
                          window.location.assign(verifyChristmasDiscordUrl);
                        else void act("gift", day);
                      }}
                    >
                      <span
                        className="yk-advent-door-ornament"
                        aria-hidden="true"
                      >
                        {!reward && day !== adventDoorCount && (
                          <span className="yk-advent-door-gift" />
                        )}
                      </span>
                      <span className="yk-advent-door-top">
                        {date ? (
                          <time
                            className="yk-advent-door-date"
                            dateTime={date.toISOString().slice(0, 10)}
                          >
                            {format.dateTime(date, {
                              day: "numeric",
                              month: "short",
                              timeZone: "UTC"
                            })}
                          </time>
                        ) : (
                          <span className="yk-advent-door-date">
                            <span className="sr-only">{t("day", { day })}</span>
                            <span aria-hidden="true">—</span>
                          </span>
                        )}
                        <span
                          className="yk-advent-door-seal"
                          aria-hidden="true"
                        />
                      </span>
                      {reward && (
                        <>
                          <span className="yk-advent-door-reward">
                            {rewardLabel(reward)}
                          </span>
                          <div
                            className="yk-advent-door-prize"
                            aria-hidden="true"
                          >
                            <AdventRewardArt reward={reward} compact />
                          </div>
                        </>
                      )}
                      {opensAt ? (
                        <AdventDoorCountdown opensAt={opensAt} />
                      ) : (
                        <small>
                          {t(
                            reward
                              ? "viewGift"
                              : claimed
                                ? "claimed"
                                : verifyDiscord
                                  ? "verifyDiscord"
                                  : canClaim
                                    ? "claim"
                                    : "locked"
                          )}
                        </small>
                      )}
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
              {event && (
                <SeasonTime startsAt={event.startsAt} endsAt={event.endsAt} />
              )}
              {event?.active && (
                <Link
                  href={christmasBackUrl}
                  className="yk-christmas-button"
                  data-variant="secondary"
                >
                  {t("shopLink", { price: number(2500) })}
                </Link>
              )}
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
                <AdventRewardArt
                  reward={displayReward}
                  treeSsr={
                    !reveal && (treeMilestone === 50 || treeMilestone === 75)
                  }
                />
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
                    : displayReward.kind === "back"
                      ? "cardBackAdded"
                      : displayReward.kind === "karas"
                        ? "karasAdded"
                        : "packAdded"
                )}
              </small>
              {rewardNoticeError && !reveal && (
                <small role="alert">{t("tree.rewardConfirmFailed")}</small>
              )}
              {displayReward.kind === "regular_lr" && !!event?.goldPacks && (
                <Link className="yk-christmas-text-link" href={goldPackUrl}>
                  {t("goToGoldPack")} <span aria-hidden="true">→</span>
                </Link>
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
