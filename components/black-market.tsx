"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { clearDealSession } from "@/lib/ui/deal-session";
import { createClient } from "@/utils/supabase/client";
import type { AuctionData } from "@/lib/data/market";
import type { AvatarFrame } from "@/lib/ui/profile-style";
import {
  EventBannerArrow,
  EventBannerClockIcon,
  EventBannerCountdown
} from "@/components/event-banner";
import "@/styles/black-market.css";

export type BlackMarketIdleStatus = "closed" | "upcoming";

export type BlackMarketEvent = {
  auctions: AuctionData[];
  timingOnly?: boolean;
  upcomingCards?: AuctionData["card"][];
  startsAt?: string | null;
  endsAt?: string | null;
  idleStatus?: BlackMarketIdleStatus;
};
export type BlackMarketActivity = {
  reminderCardIds: string[];
  lastEdition: {
    openingDay: string;
    endsAt: string;
    settling: boolean;
    lots: {
      id: string;
      card: AuctionData["card"];
      amount: number;
      sold: boolean;
      bidStatus: "won" | null;
      winnerName?: string | null;
      winnerAvatarUrl?: string | null;
      winnerAvatarFrame?: AvatarFrame | null;
    }[];
  } | null;
};
const BlackMarketListings = dynamic(
  () => import("@/components/black-market-listings")
);
// Wake at the start of the late-bid window and just after each deadline.
export function blackMarketRefreshDelay(
  event: BlackMarketEvent | null,
  now: number,
  listings: boolean
) {
  let delay = 15_000;
  const untilReveal = Date.parse(event?.startsAt ?? "") - now - 48 * 3600_000;
  if (untilReveal > 0) delay = Math.min(delay, untilReveal + 200);
  for (const date of [event?.startsAt, event?.endsAt]) {
    const remaining = Date.parse(date ?? "") - now;
    if (remaining > 0) delay = Math.min(delay, remaining + 200);
  }
  for (const auction of event?.auctions ?? []) {
    const remaining = Date.parse(auction.endsAt) - now;
    if (!(remaining > 0)) continue;
    delay = Math.min(delay, remaining + 200);
    if (listings) {
      delay = Math.min(
        delay,
        remaining <= 180_000 ? 3000 : remaining - 180_000
      );
    }
  }
  return delay;
}

export function useBlackMarketEvent(
  enabled = true,
  includeActivity = false,
  compact = !includeActivity
) {
  const [event, setEvent] = useState<BlackMarketEvent | null>();
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState<number>();
  const [activity, setActivity] = useState<BlackMarketActivity>();
  const [activityFailed, setActivityFailed] = useState(false);
  const refreshRef = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let requestId = 0;
    let timer: number | undefined;
    let latest: BlackMarketEvent | null = null;
    let failures = 0;
    const refresh = async () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const id = ++requestId;
      try {
        const { data, error } = await createClient().rpc(
          compact ? "get_black_market_timing" : "get_black_market_event"
        );
        if (!active || id !== requestId) return;
        if (error) throw error;
        failures = 0;
        latest = data
          ? { ...data, auctions: data.auctions ?? [], timingOnly: compact }
          : null;
        const loaded = latest;
        setEvent(previous => {
          // Keep the last grid while visiting the Deal, only within the same edition.
          if (!loaded || previous?.startsAt !== loaded.startsAt || !previous)
            return loaded;
          const sameLots =
            compact ||
            JSON.stringify(previous.auctions) ===
              JSON.stringify(loaded.auctions);
          return sameLots
            ? {
                ...loaded,
                auctions: previous.auctions,
                upcomingCards: compact
                  ? previous.upcomingCards
                  : loaded.upcomingCards
              }
            : loaded;
        });
        setFailed(false);
        setNow(Date.now());
      } catch {
        if (active && id === requestId) {
          failures++;
          setFailed(true);
        }
      } finally {
        if (active && id === requestId && !document.hidden) {
          const delay = failures
            ? Math.min(30000, 3000 * 2 ** (failures - 1))
            : blackMarketRefreshDelay(latest, Date.now(), !compact);
          // Keep deadlines precise and spread routine refreshes across clients.
          const jitter = delay >= 3000 ? Math.random() * 250 : 0;
          timer = window.setTimeout(() => void refresh(), delay + jitter);
        }
      }
    };
    refreshRef.current = refresh;
    void refresh();
    // Only the hub needs a page-wide clock. The market has isolated timers.
    const tick = includeActivity
      ? undefined
      : window.setInterval(() => {
          if (!document.hidden) setNow(Date.now());
        }, 1000);
    const visible = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener("visibilitychange", visible);
    return () => {
      active = false;
      refreshRef.current = null;
      window.clearInterval(tick);
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [enabled, includeActivity, compact]);

  const activityRefresh = useRef<() => Promise<void>>(undefined);
  const loadingEvent = event === undefined;
  const edition = event?.startsAt;
  const live =
    !!edition &&
    (now ?? 0) >= Date.parse(edition) &&
    !!event?.endsAt &&
    (now ?? 0) < Date.parse(event.endsAt);
  useEffect(() => {
    if (!enabled || !includeActivity || loadingEvent || (compact && live))
      return;
    let active = true,
      request = 0;
    let timer: number | undefined;
    const refresh = async () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const id = ++request;
      let repeat = true;
      try {
        const { data, error } = await createClient().rpc(
          "get_black_market_activity"
        );
        if (!active || id !== request) return;
        if (error) throw error;
        const next = data as BlackMarketActivity;
        setActivity(next);
        setActivityFailed(false);
        repeat = !!next.lastEdition?.settling;
      } catch {
        if (active && id === request) setActivityFailed(true);
      } finally {
        if (active && id === request && repeat)
          timer = window.setTimeout(refresh, 15000);
      }
    };
    activityRefresh.current = refresh;
    void refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      active = false;
      activityRefresh.current = undefined;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [enabled, includeActivity, compact, edition, live, loadingEvent]);
  // Wake even when the network is slow or down at a boundary.
  useEffect(() => {
    if (!enabled || !includeActivity || !event || !now) return;
    const boundary = Math.min(
      ...[
        event.startsAt,
        event.endsAt,
        ...(compact ? [] : event.auctions.map(lot => lot.endsAt))
      ]
        .map(date => Date.parse(date ?? ""))
        .filter(time => time > now)
    );
    if (!Number.isFinite(boundary)) return;
    const timer = window.setTimeout(
      () => {
        if (!document.hidden) setNow(Date.now());
      },
      Math.min(2147483647, Math.max(0, boundary - Date.now()))
    );
    return () => window.clearTimeout(timer);
  }, [event, now, enabled, includeActivity, compact]);
  return {
    event,
    failed,
    now,
    activity,
    activityFailed,
    refreshActivity: () => activityRefresh.current?.(),
    refresh: () => refreshRef.current?.()
  };
}

export function getBlackMarketHubTiming(
  event: BlackMarketEvent | null,
  now = 0
):
  | { status: "live"; deadline: string }
  | {
      status: BlackMarketIdleStatus;
      deadline?: string;
    } {
  if (event?.startsAt && now < Date.parse(event.startsAt)) {
    return { status: "upcoming", deadline: event.startsAt };
  }
  const deadline = event?.endsAt ?? event?.auctions[0]?.endsAt;
  if (
    (event?.auctions.length || (event?.timingOnly && event.startsAt)) &&
    deadline &&
    now < Date.parse(deadline)
  ) {
    return { status: "live", deadline };
  }
  return { status: event?.idleStatus ?? "upcoming" };
}

export function BlackMarketHubCard({
  event,
  now
}: {
  event: BlackMarketEvent | null;
  now?: number;
}) {
  const t = useTranslations("blackMarket");
  const te = useTranslations("events");
  const { status, deadline } = getBlackMarketHubTiming(event, now);
  return (
    <li className="yk-black-market-event-row" data-event="black-market">
      <Link
        href="/black-market"
        className="yk-event-banner-link yk-black-market-event-link"
      >
        <div className="yk-black-market-event-body">
          <div className="yk-black-market-event-title">
            <h3>{t("title")}</h3>
            <p>{t("tagline")}</p>
          </div>
        </div>
        <div className="yk-event-banner-footer">
          <span className="yk-event-status" data-status={status}>
            {status === "closed"
              ? t("closed")
              : deadline
                ? te(status)
                : t("comingSoon")}
          </span>
          <span className="yk-event-banner-separator" aria-hidden="true" />
          <span className="yk-event-banner-time">
            <EventBannerClockIcon />
            {deadline ? (
              <>
                <span className="sr-only">
                  {t(status === "upcoming" ? "opensIn" : "endsIn")}
                </span>
                <EventBannerCountdown end={deadline} now={now} />
              </>
            ) : (
              t(status === "closed" ? "noDate" : "soon")
            )}
          </span>
          <EventBannerArrow />
        </div>
      </Link>
    </li>
  );
}

export function BlackMarketPanel({
  preview,
  previewNow,
  viewerId
}: {
  preview?: BlackMarketEvent;
  previewNow?: number;
  viewerId?: string;
}) {
  const t = useTranslations("blackMarket");
  const [compact, setCompact] = useState(false);
  const [heldEdition, setHeldEdition] = useState<string>();
  const [closedDeal, setClosedDeal] = useState(false);
  const live = useBlackMarketEvent(!preview, true, compact);
  const event = preview ?? live.event;
  const now = live.now ?? previewNow;
  const startsAt = event?.startsAt ?? undefined;
  const endsAt = event?.endsAt ?? undefined;
  const upcoming = !!startsAt && (now ?? 0) < Date.parse(startsAt);
  const closed = !!endsAt && now != null && now >= Date.parse(endsAt);
  const open = !upcoming && !closed && !!(startsAt || event?.auctions.length);
  const editionId =
    heldEdition ?? startsAt ?? live.activity?.lastEdition?.openingDay;
  const holding = !!heldEdition;
  const loaded = event !== undefined;
  useEffect(() => {
    if (!preview && loaded && !open && !holding) clearDealSession();
  }, [preview, loaded, open, holding]);
  const dealClosed = holding && (!open || heldEdition !== startsAt);
  return (
    <BlackMarketListings
      key={JSON.stringify([viewerId, editionId])}
      editionId={editionId}
      onCompact={setCompact}
      dealClosed={dealClosed}
      onHoldDeal={(hold, failed) => {
        if (hold) setClosedDeal(false);
        else if (failed && endsAt && Date.now() >= Date.parse(endsAt))
          setClosedDeal(true);
        setHeldEdition(hold ? editionId : undefined);
      }}
      auctions={open ? event?.auctions : undefined}
      upcomingCards={upcoming ? event?.upcomingCards : undefined}
      open={holding || open}
      now={now}
      viewerId={viewerId}
      activity={live.activity}
      activityFailed={live.activityFailed}
      onReminderChange={
        !preview
          ? async (cardId, enabled) => {
              const { error } = await createClient().rpc(
                "set_black_market_reminder",
                {
                  p_card_id: cardId,
                  p_enabled: enabled
                }
              );
              if (error) throw error;
              await live.refreshActivity();
            }
          : undefined
      }
      deadline={upcoming ? startsAt : closed ? undefined : endsAt}
      upcoming={upcoming}
      notice={
        closedDeal && !open
          ? t("altar.closedDuringDeal")
          : live.failed && !preview
            ? t("unavailable")
            : event === undefined
              ? t("loading")
              : !holding && !upcoming && !open
                ? t("noEdition")
                : undefined
      }
    />
  );
}
