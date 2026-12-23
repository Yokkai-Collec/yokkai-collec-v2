"use client";
import { useTranslations, useFormatter } from "next-intl";
import {
  notificationItem,
  notificationStyle,
  type NotificationItem
} from "@/lib/notification-item";
export {
  notificationItem,
  type NotificationItem
} from "@/lib/notification-item";

import { useSyncExternalStore } from "react";
import { i18nEnabled } from "@/i18n/locale";
const subscribeToHydration = () => () => {};

import Link from "next/link";
import { LocaleSelector } from "@/components/locale-controls";
import Image from "next/image";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { CollectedCard } from "@/lib/data/cards";
import { Avatar, Karas, NotificationBellIcon } from "@/components/ui";
import "@/styles/topbar.css";
import {
  markNotificationRead,
  type AppNotification
} from "@/lib/data/notifications";
import { useSfx } from "@/hooks/use-sfx";
import { useNotificationFeed } from "@/hooks/use-notification-feed";
import { useSocialUnread } from "@/hooks/use-social-unread";
import type { SocialUnreadAdapter } from "@/lib/data/social-unread";
import { UnreadBadge } from "@/components/unread-badge";
import { useBoostersLoadPriority } from "@/components/boosters-load-priority";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { ProPromotion } from "@/components/pro-promotion";
import { getProfile, type Profile } from "@/lib/data/profile";
import { PlayerTitle, NewTitlesBadge } from "@/components/player-title";
import { subscribePlayerSnapshotInvalidation } from "@/lib/data/player-state";

import dynamic from "next/dynamic";
const DailyLogin = dynamic(() => import("@/components/daily-login"), {
  ssr: false
});

const RequestRefund = dynamic(
  () => import("@/components/market-request-refund")
);

const RequestCardPreviews = dynamic(
  () => import("@/components/request-card-previews")
);

function TitleCrown() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="currentColor"
    >
      <path
        fillRule="evenodd"
        d="M2 7.5 7.5 11 12 4l4.5 7L22 7.5 19.5 17h-15Zm10 3-2 2.5 2 2.5 2-2.5Z"
      />
      <path
        d="M5.5 19.5h13"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <circle cx="12" cy="4" r="1.5" />
      <circle cx="2.5" cy="7.5" r="1.25" />
      <circle cx="21.5" cy="7.5" r="1.25" />
    </svg>
  );
}

export function useNotificationItems(notifications?: AppNotification[]) {
  const t = useTranslations("topbar");
  const tAchievements = useTranslations("achievementUi");
  const tMissions = useTranslations("missionUi");
  const tCatalogue = useTranslations("achievementCatalog");
  const titles = useTranslations("playerTitles.names");
  const badgeNames = useTranslations("loyalty.names");
  const fmt = useFormatter();
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false
  );
  return notifications?.map(item =>
    notificationItem(
      item,
      t,
      i18nEnabled()
        ? hydrated
          ? fmt.dateTime(new Date(item.createdAt), {
              year: "numeric",
              month: "numeric",
              day: "numeric",
              hour: "numeric",
              minute: "numeric",
              second: "numeric",
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
            })
          : "—"
        : undefined,
      i18nEnabled() ? tAchievements : undefined,
      tMissions,
      tCatalogue,
      titles,
      badgeNames
    )
  );
}

export function Topbar({
  view,
  account,
  name: providedName,
  preview = false,
  karas,
  infoError,
  onRetryInfo,
  notifications,
  notificationUnread,
  onNotificationPanel,
  progressUnread,
  unseenTitleCount: providedUnseenTitleCount,
  playerTitleId,
  profileHref = "/profile",
  socialUnread,
  notificationError: externalNotificationError,
  onRetryNotifications,
  onRefreshNotifications,
  onReadAll,
  onOpenNotification
}: {
  view:
    | "home"
    | "packs"
    | "collection"
    | "leaderboard"
    | "profile"
    | "friends"
    | "feed"
    | "market"
    | "auction"
    | "trades"
    | "search"
    | "wishlist"
    | "shop"
    | "admin"
    | "achievements"
    | "settings"
    | "events";
  account?: ReactNode;
  name?: string;
  preview?: boolean;
  collection?: CollectedCard[];
  karas?: number;
  infoError?: string;
  onRetryInfo?: () => void;
  notifications?: NotificationItem[];
  notificationUnread?: number;
  onNotificationPanel?: (open: boolean) => void;
  progressUnread?: number | null;
  unseenTitleCount?: number;
  playerTitleId?: string;
  profileHref?: string;
  socialUnread?: SocialUnreadAdapter;
  notificationError?: string;
  onRetryNotifications?: () => void;
  onRefreshNotifications?: () => void;
  onReadAll?: () => void;
  onOpenNotification?: (id: string, href: string) => Promise<void>;
}) {
  const t = useTranslations("topbar");
  const tTitles = useTranslations("playerTitles");
  const sound = useSfx();
  const secondaryReady = useBoostersLoadPriority() >= 2 && !preview;
  const isAdmin = useIsAdmin(secondaryReady);
  const [panel, setPanel] = useState<"notifications" | "account" | null>(null);
  const [refundId, setRefundId] = useState<string>();
  const [mobileMenu, setMobileMenu] = useState(false);
  const [profile, setProfile] = useState<Profile>();
  const accountTrigger = useRef<HTMLButtonElement>(null);
  const [accountActions, setAccountActions] = useState<HTMLElement | null>(
    null
  );
  const avatarUrl = profile?.avatarUrl ?? undefined;
  const newTitleCount =
    providedUnseenTitleCount ?? profile?.unseenTitleIds?.length ?? 0;
  const feed = useNotificationFeed(
    !notifications && secondaryReady,
    undefined,
    true
  );
  const setNotificationPanel = onNotificationPanel ?? feed.setPanelOpen;
  useEffect(() => {
    if (panel !== "notifications") setNotificationPanel(false);
  }, [panel, setNotificationPanel]);
  const social = useSocialUnread(
    socialUnread,
    secondaryReady && (!!socialUnread || !notifications)
  );
  const loaded = useNotificationItems(feed.notifications);
  const allNotifications = notifications ?? loaded;
  const badge = notifications ? notificationUnread : feed.unread;
  const shown =
    panel === "notifications" && badge !== undefined
      ? undefined
      : allNotifications?.filter(n => !n.profileOnly);
  const visibleNotificationError = externalNotificationError ?? feed.error;
  const unread = badge ?? shown?.filter(n => !n.read).length;
  const unreadProgress =
    progressUnread ??
    feed.progressUnread ??
    allNotifications?.filter(n => !n.read && n.progressCompletion).length ??
    0;
  const progressBadge = (count: number) =>
    count > 0 && (
      <span className="yk-progress-badge" aria-hidden="true">
        {count > 99 ? "99+" : count}
      </span>
    );
  const progressDescriptionId =
    unreadProgress > 0 ? "account-progress" : undefined;
  const titleDescriptionId =
    newTitleCount > 0 ? "account-new-titles" : undefined;
  const name = providedName || profile?.pseudo;
  useEffect(() => {
    let active = true;
    if (!secondaryReady) return;
    const refreshProfile = () =>
      void getProfile().then(
        profile => {
          if (active) {
            setProfile(profile);
          }
        },
        () => undefined
      );
    refreshProfile();
    const unsubscribe = subscribePlayerSnapshotInvalidation(scopes => {
      if (scopes.includes("profile")) refreshProfile();
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [secondaryReady]);
  useEffect(() => {
    if (!panel) return;
    const panelId = `${panel}-panel`;
    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (target?.closest(`#${panelId},[aria-controls="${panelId}"]`)) return;
      setPanel(null);
    };
    document.addEventListener("pointerdown", closeOnOutsidePointer);
    return () =>
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
  }, [panel]);
  async function readAll() {
    if (onReadAll) await onReadAll();
    else {
      await markNotificationRead();
      feed.markAllRead();
    }
  }
  function toggleNotifications() {
    if (panel === "notifications") {
      setPanel(null);
      return;
    }
    setNotificationPanel(true);
    setPanel("notifications");
    if (notifications) onRefreshNotifications?.();
    else void feed.refresh();
  }
  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-full focus:bg-accent-gold focus:p-3 focus:text-void"
      >
        {t("skipToContent")}
      </a>
      {shown?.some(
        n => n.kind === "request-refund" && (!n.read || n.id === refundId)
      ) && (
        <RequestRefund
          items={shown}
          selected={refundId}
          onClose={() => setRefundId(undefined)}
          refresh={onRefreshNotifications ?? feed.refresh}
        />
      )}
      <header
        className="yk-topbar"
        data-mobile-menu={mobileMenu ? "open" : "closed"}
      >
        <Link href="/" className="yk-brand" aria-label={t("yokkaiCollecHome")}>
          <Image
            className="yk-brand-image"
            src="/assets/brand-logo-ice-retro.png"
            alt=""
            width={1672}
            height={941}
            sizes="112px"
            priority
          />
        </Link>
        <nav
          id="primary-navigation"
          aria-label={t("mainNavigation")}
          className="yk-primary-nav"
        >
          <Link href="/" aria-current={view === "home" ? "page" : undefined}>
            {t("home")}
          </Link>
          <Link
            href="/boosters"
            aria-current={view === "packs" ? "page" : undefined}
          >
            {t("packs")}
          </Link>
          <Link
            href="/collection"
            aria-current={view === "collection" ? "page" : undefined}
          >
            {t("collection")}
          </Link>
          <Link
            href="/market"
            aria-current={
              view === "market" || view === "auction" ? "page" : undefined
            }
          >
            {t("market")}
          </Link>
          <Link
            href="/events"
            aria-current={view === "events" ? "page" : undefined}
            onClick={() => setMobileMenu(false)}
          >
            {t("events")}
          </Link>
          <Link
            href="/trades"
            aria-current={view === "trades" ? "page" : undefined}
            onClick={() => setMobileMenu(false)}
          >
            {t("trades")}
          </Link>
          <Link
            href="/social"
            aria-current={
              view === "feed" || view === "friends" || view === "leaderboard"
                ? "page"
                : undefined
            }
            onClick={() => setMobileMenu(false)}
          >
            <span className="yk-friends-nav-label">
              {t("social")}
              <UnreadBadge
                variant="nav"
                count={social?.requestCount ?? 0}
                label={t("pendingFriendRequests")}
                singularLabel={t("pendingFriendRequest")}
              />
            </span>
          </Link>
          <Link
            href="/catalog"
            aria-current={
              view === "search" || view === "wishlist" ? "page" : undefined
            }
            onClick={() => setMobileMenu(false)}
          >
            {t("catalog")}
          </Link>
          <Link
            href="/shop"
            aria-current={view === "shop" ? "page" : undefined}
            onClick={() => setMobileMenu(false)}
          >
            {t("shop")}
          </Link>
          {isAdmin && (
            <Link
              href="/admin/cards"
              aria-current={view === "admin" ? "page" : undefined}
            >
              Admin
            </Link>
          )}
        </nav>
        <div className="yk-topbar-actions">
          <button
            type="button"
            className="yk-icon-button yk-menu-toggle"
            aria-label={mobileMenu ? t("closeMenu") : t("openMenu")}
            aria-expanded={mobileMenu}
            aria-controls="primary-navigation"
            onClick={() => setMobileMenu(open => !open)}
          >
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path
                d={
                  mobileMenu
                    ? "M6 6l12 12M18 6 6 18"
                    : "M4 7h16M4 12h16M4 17h16"
                }
              />
            </svg>
          </button>
          <button
            type="button"
            onClick={sound.toggle}
            aria-pressed={sound.enabled}
            aria-label={sound.enabled ? t("disableSound") : t("enableSound")}
            title={sound.enabled ? t("soundOn") : t("soundOff")}
            className="yk-icon-button"
          >
            <svg
              aria-hidden="true"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            >
              <path d="M4 9h4l5-4v14l-5-4H4z" />
              {sound.enabled ? (
                <path d="M17 8a6 6 0 0 1 0 8M20 5a10 10 0 0 1 0 14" />
              ) : (
                <path d="m17 9 5 6m0-6-5 6" />
              )}
            </svg>
          </button>
          <div className="relative">
            <button
              type="button"
              className="yk-icon-button"
              aria-label={t("notificationCount", { count: unread ?? 0 })}
              aria-expanded={panel === "notifications"}
              aria-controls="notifications-panel"
              onClick={toggleNotifications}
            >
              <NotificationBellIcon />
              {!!unread && (
                <span className="absolute -top-1 -right-1 min-w-4 rounded-full bg-danger px-1 text-[10px] text-void">
                  {unread}
                </span>
              )}
            </button>
            {panel === "notifications" && (
              <>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={t("closeNotifications")}
                  className="yk-notification-backdrop"
                  onClick={() => setPanel(null)}
                />
                <section
                  id="notifications-panel"
                  aria-label={t("notifications")}
                  className="yk-notifications"
                  onKeyDown={e => {
                    if (e.key === "Escape") setPanel(null);
                  }}
                >
                  <div className="yk-notification-head">
                    <div>
                      <h2>{t("notifications")}</h2>
                      {shown && <p>{t("unread", { count: unread ?? 0 })}</p>}
                    </div>
                    {!!unread && (
                      <button onClick={() => void readAll()}>
                        {t("markAllAsRead")}
                      </button>
                    )}
                  </div>
                  {visibleNotificationError ? (
                    <div
                      role="alert"
                      className="yk-notification-state is-error"
                    >
                      <span aria-hidden="true">!</span>
                      <strong>{t("couldnTLoadYourNotifications")}</strong>
                      <p>{visibleNotificationError}</p>
                      <button
                        type="button"
                        className="yk-button yk-button-secondary"
                        onClick={() => {
                          if (onRetryNotifications) onRetryNotifications();
                          else feed.retry();
                        }}
                      >
                        {t("tryAgain")}
                      </button>
                    </div>
                  ) : !shown ? (
                    <div className="yk-notification-state">
                      <span className="yk-skeleton block h-10 w-10" />
                      <p>{t("loadingNotifications")}</p>
                    </div>
                  ) : shown.length === 0 ? (
                    <div className="yk-notification-state">
                      <span aria-hidden="true">♢</span>
                      <strong>{t("noNotificationsYet")}</strong>
                      <p>{t("youReAllCaughtUpYourAlertsAndActivityWill")}</p>
                    </div>
                  ) : (
                    <ul className="yk-notification-list">
                      {shown.map(n => {
                        const [glyph, color, src = n.proBadgeSrc] =
                          notificationStyle[n.kind];
                        const purchasedCard =
                          n.kind === "won" && n.requestCards?.length === 1;
                        const content = (
                          <>
                            {purchasedCard ? (
                              <RequestCardPreviews item={n} />
                            ) : (
                              <span
                                className={`flex size-9 shrink-0 items-center justify-center rounded-input ${color}`}
                              >
                                {n.kind === "player-title" ? (
                                  <TitleCrown />
                                ) : src ? (
                                  <Image
                                    src={src}
                                    width={36}
                                    height={36}
                                    alt=""
                                    unoptimized
                                  />
                                ) : (
                                  glyph || (
                                    <span
                                      aria-hidden="true"
                                      className="yk-karas-gem"
                                    />
                                  )
                                )}
                              </span>
                            )}
                            <span className="min-w-0 flex-1 text-xs leading-5">
                              <strong className="font-semibold text-ink">
                                {n.title}
                              </strong>
                              <span className="block text-ink-2">{n.text}</span>
                              {n.requestCards && !purchasedCard && (
                                <RequestCardPreviews item={n} />
                              )}
                              {n.kind === "pro-badge" && (
                                <span className="block font-semibold text-accent-gold">
                                  {t("notificationProBadgeLink")} →
                                </span>
                              )}
                              <span className="text-ink-3">{n.time}</span>
                            </span>
                            {!n.read && (
                              <span
                                aria-label={t("unreadLabel")}
                                className="mt-2 size-1.5 shrink-0 rounded-full bg-accent-gold"
                              />
                            )}
                          </>
                        );
                        return (
                          <li
                            key={n.id}
                            className={n.read ? "is-read" : "is-unread"}
                            data-notification-kind={n.kind}
                          >
                            {n.href ? (
                              <Link
                                href={n.href}
                                onClick={e => {
                                  e.preventDefault();
                                  if (n.kind === "request-refund") {
                                    setPanel(null);
                                    setRefundId(n.id);
                                    return;
                                  }
                                  void (onOpenNotification
                                    ? onOpenNotification(n.id, n.href!)
                                    : markNotificationRead(n.id).then(() =>
                                        window.location.assign(n.href!)
                                      ));
                                }}
                              >
                                {content}
                              </Link>
                            ) : (
                              <div>{content}</div>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              </>
            )}
          </div>
          <span
            className="yk-balance"
            title={karas == null ? t("loadingBalance") : t("myBalance")}
          >
            {infoError ? (
              <button
                type="button"
                className="text-xs text-danger-ink"
                title={infoError}
                onClick={onRetryInfo}
              >
                {t("balanceAndUsernameUnavailableTryAgain")}
              </button>
            ) : karas == null ? (
              <span
                role="status"
                aria-label={t("loadingKarasBalance")}
                className="yk-balance-skeleton"
              />
            ) : (
              <Karas amount={karas} className="yk-karas-gold" />
            )}
          </span>
          <div className="relative">
            <button
              type="button"
              ref={accountTrigger}
              aria-label={t("openMyAccount")}
              aria-describedby={
                [progressDescriptionId, titleDescriptionId]
                  .filter(Boolean)
                  .join(" ") || undefined
              }
              title={t("myAccount")}
              aria-expanded={panel === "account"}
              aria-controls="account-panel"
              className="yk-account-trigger"
              onClick={() =>
                setPanel(current => (current === "account" ? null : "account"))
              }
            >
              <span className="yk-account-avatar">
                <Avatar name={name || "Account"} image={avatarUrl} />
                {progressBadge(unreadProgress + newTitleCount)}
              </span>
              <svg
                aria-hidden="true"
                width="12"
                height="12"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="m7 10 5 5 5-5" />
              </svg>
            </button>
            {progressDescriptionId && (
              <span id={progressDescriptionId} className="sr-only">
                {t("unreadProgress", { count: unreadProgress })}
              </span>
            )}
            {titleDescriptionId && (
              <span id={titleDescriptionId} className="sr-only">
                {tTitles("newTitles", { count: newTitleCount })}
              </span>
            )}
            {panel === "account" && (
              <>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={t("closeAccountMenu")}
                  className="yk-notification-backdrop yk-account-backdrop"
                  onClick={() => setPanel(null)}
                />
                <section
                  id="account-panel"
                  aria-label={t("profileMenu")}
                  className="yk-account-panel"
                  onKeyDown={event => {
                    if (event.key === "Escape") setPanel(null);
                  }}
                >
                  <p className="yk-account-overline">{t("playerProfile")}</p>
                  <div className="yk-account-summary">
                    <Avatar
                      name={name || "Account"}
                      image={avatarUrl}
                      size={40}
                    />
                    <div>
                      <strong>{name || "Account"}</strong>
                      <span className="yk-account-title-line">
                        @{name || "account"} ·{" "}
                        <PlayerTitle
                          titleId={playerTitleId ?? profile?.titleId}
                        />
                      </span>
                      {karas != null && (
                        <small className="yk-account-karas">
                          {karas.toLocaleString("en-US")} Karas
                        </small>
                      )}
                    </div>
                    <LocaleSelector />
                  </div>
                  <nav
                    ref={setAccountActions}
                    aria-label={t("profileActions")}
                    className="yk-account-actions"
                  >
                    <div className="yk-account-profile">
                      <Link
                        href={profileHref}
                        className="yk-account-action"
                        onClick={() => setPanel(null)}
                        aria-describedby={titleDescriptionId}
                      >
                        <svg
                          aria-hidden="true"
                          width="18"
                          height="18"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                        >
                          <circle cx="12" cy="8" r="4" />
                          <path d="M4 21a8 8 0 0 1 16 0" />
                        </svg>
                        {t("viewMyProfile")}
                      </Link>
                      <span className="yk-account-title-notice">
                        <NewTitlesBadge count={newTitleCount} />
                      </span>
                    </div>
                    <Link
                      href="/settings"
                      className="yk-account-action"
                      onClick={() => setPanel(null)}
                    >
                      <svg
                        aria-hidden="true"
                        width="18"
                        height="18"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                      >
                        <circle cx="12" cy="12" r="3" />
                        <path
                          strokeLinejoin="round"
                          d="M10 2h4l.5 2 2 1 2-1 2 2-1 2 1 2 1.5.5v3l-1.5.5-1 2 1 2-2 2-2-1-2 1-.5 2h-4l-.5-2-2-1-2 1-2-2 1-2-1-2-1.5-.5v-3l1.5-.5 1-2-1-2 2-2 2 1 2-1Z"
                        />
                      </svg>
                      {t("settings")}
                    </Link>
                    <div className="yk-account-achievements">
                      <Link
                        href="/achievements"
                        className="yk-account-action"
                        onClick={() => setPanel(null)}
                        aria-describedby={progressDescriptionId}
                      >
                        <svg
                          aria-hidden="true"
                          width="18"
                          height="18"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                        >
                          <path d="M8 3h8v6a4 4 0 0 1-8 0V3ZM10 17h4M12 13v4M8 21h8M8 6H4v2a4 4 0 0 0 4 4M16 6h4v2a4 4 0 0 1-4 4" />
                        </svg>
                        {t("myAchievements")}
                      </Link>
                      {progressBadge(unreadProgress)}
                    </div>
                  </nav>
                  <div className="yk-account-separator" />
                  {account || (
                    <p className="yk-account-unavailable">
                      {t("sessionUnavailable")}
                    </p>
                  )}
                </section>
              </>
            )}
          </div>
        </div>
      </header>
      {secondaryReady && profile?.id && view !== "admin" && (
        <DailyLogin
          key={profile.id}
          userId={profile.id}
          pseudo={profile.pseudo}
          avatar={profile.avatarUrl}
          menu={accountActions}
          onSelect={() => {
            setPanel(null);
            accountTrigger.current?.focus({ preventScroll: true });
          }}
        />
      )}
      <ProPromotion
        enabled={secondaryReady && view === "home"}
        dismissible={false}
        page="home"
      />
    </>
  );
}
