"use client";
import { useLocale, useTranslations } from "next-intl";
import { i18nEnabled } from "@/i18n/locale";

/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore
} from "react";
import { StyledPlayerAvatar } from "@/components/styled-player-avatar";
import { StyledPlayerName } from "@/components/styled-player-name";
import { WallPostInteractions } from "@/components/wall-post-interactions";
import { WallMentionText } from "@/components/wall-mentions";
import { ProfileWall } from "@/components/profile-wall";
import { type WallAdapter } from "@/lib/data/profile-wall";
import type { WallInteractions } from "@/lib/data/wall-interactions";
import {
  getFriendFeed,
  getPublicFeed,
  type FriendFeedPage,
  type FriendFeedPost,
  type FriendFeedLoader
} from "@/lib/data/friend-feed";
import { publicPostHref } from "@/lib/ui/public-post-link";
import "@/styles/friend-feed.css";

const subscribeToHydration = () => () => {};

function HomeFeedActions({
  post,
  originalPost,
  adapter
}: {
  post: FriendFeedPost;
  originalPost: ReactNode;
  adapter?: WallInteractions;
}) {
  const container = useRef<HTMLDivElement>(null),
    [visible, setVisible] = useState(false);
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") {
      let active = true;
      void Promise.resolve().then(() => {
        if (active) setVisible(true);
      });
      return () => {
        active = false;
      };
    }
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "160px" }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="yk-home-post-actions" ref={container}>
      {visible && (
        <WallPostInteractions
          postId={post.id}
          initialActivity={post.activity}
          originalPost={originalPost}
          adapter={adapter}
          compact
          hideUnavailable
        />
      )}
    </div>
  );
}

export function HomeFriendFeed({
  initial,
  initialError = "",
  viewer,
  wallAdapter,
  interactions,
  scope = "friends",
  load = scope === "everyone" ? getPublicFeed : getFriendFeed
}: {
  initial: FriendFeedPage;
  scope?: "friends" | "everyone";
  initialError?: string;
  viewer?: FriendFeedPost["author"];
  wallAdapter?: WallAdapter;
  interactions?: WallInteractions;
  load?: FriendFeedLoader;
}) {
  const t = useTranslations("homeFriendFeed");
  const locale = useLocale();
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false
  );
  const [page, setPage] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);
  const request = useRef(0);
  const timeline = useRef<HTMLDivElement>(null);
  const cancel = useCallback(() => {
    request.current++;
  }, []);

  useEffect(() => {
    const id = ++request.current;
    void Promise.resolve().then(() => {
      if (request.current !== id) return;
      setPage(initial);
      setBusy(false);
      setError(initialError);
    });
    return cancel;
  }, [initial, initialError, cancel]);

  const reload = useCallback(
    async (clear = false) => {
      const id = ++request.current;
      setBusy(true);
      setError("");
      // Block changes hide cached posts immediately; ordinary refreshes keep previews.
      if (clear) setPage({ items: [], next: null });
      try {
        const next = await load();
        if (scope === "everyone" && next.available === false)
          throw new Error("PUBLIC_FEED_UNAVAILABLE");
        if (id === request.current) setPage(next);
      } catch {
        if (id === request.current) {
          setPage({ items: [], next: null });
          setError("refreshFailed");
        }
      } finally {
        if (id === request.current) {
          setBusy(false);
        }
      }
    },
    [load, scope]
  );

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") void reload();
    };
    const blockChanged = () => void reload(true);
    window.addEventListener("focus", refresh);
    window.addEventListener("player-block-changed", blockChanged);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      window.removeEventListener("player-block-changed", blockChanged);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [reload]);

  useEffect(() => {
    const strip = timeline.current;
    if (!strip || scope === "everyone") return;
    const scroll = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest("dialog"))
        return;
      if (event.ctrlKey || Math.abs(event.deltaX) > Math.abs(event.deltaY))
        return;
      if (strip.scrollWidth <= strip.clientWidth || !event.deltaY) return;
      event.preventDefault();
      strip.scrollLeft +=
        event.deltaY *
        (event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? strip.clientWidth
            : 1);
    };
    strip.addEventListener("wheel", scroll, { passive: false });
    return () => strip.removeEventListener("wheel", scroll);
  }, [scope]);

  const [edges, setEdges] = useState({ start: true, end: true });
  useEffect(() => {
    const strip = timeline.current;
    if (!strip || scope !== "everyone") return;
    const measure = () => {
      const start = strip.scrollLeft <= 1;
      const end = strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 1;
      setEdges(old =>
        old.start === start && old.end === end ? old : { start, end }
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(strip);
    strip.addEventListener("scroll", measure);
    return () => {
      observer.disconnect();
      strip.removeEventListener("scroll", measure);
    };
  }, [scope, page.items.length]);

  function moveFeed(direction: number) {
    const strip = timeline.current;
    const post = strip?.querySelector<HTMLElement>("[data-feed-post]");
    if (!strip || !post) return;
    const step =
      post.offsetWidth + parseFloat(getComputedStyle(strip).columnGap);
    strip.scrollBy({
      left: direction * step,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth"
    });
  }

  return (
    <section
      className="yk-friend-feed"
      data-feed-scope={scope}
      aria-labelledby="home-friend-feed"
    >
      <header className="yk-feed-heading">
        <div>
          <h2 id="home-friend-feed">
            {scope === "everyone" && (
              <svg
                className="yk-home-section-icon"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M7.5 17 3 21V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v6a4 4 0 0 1-4 4H7.5ZM7.5 8h9m-9 4h6" />
              </svg>
            )}
            {t(scope === "everyone" ? "everyoneFeed" : "friendFeed")}
          </h2>
          {scope === "friends" && <Link href="/social">{t("seeAll")}</Link>}
        </div>
        {scope === "everyone" && !(edges.start && edges.end) && (
          <div className="yk-feed-paging">
            {([-1, 1] as const).map(direction => (
              <button
                type="button"
                key={direction}
                aria-label={t(direction < 0 ? "previousPost" : "nextPost")}
                disabled={direction < 0 ? edges.start : edges.end}
                onClick={() => moveFeed(direction)}
              >
                <svg
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d={direction < 0 ? "m15 6-6 6 6 6" : "m9 6 6 6-6 6"} />
                </svg>
              </button>
            ))}
          </div>
        )}
        <Link
          href={scope === "everyone" ? "/social/everyone" : "/profile?tab=wall"}
          className={
            scope === "everyone"
              ? "yk-home-section-link"
              : "yk-button yk-button-primary yk-home-panel-action"
          }
        >
          {t(scope === "everyone" ? "viewPublicFeed" : "viewMyWall")}
          <span aria-hidden="true">↗</span>
        </Link>
      </header>
      {viewer && (
        <div id="home-feed-composer" className="yk-feed-composer" hidden>
          <ProfileWall
            ownerId={viewer.id}
            pseudo={viewer.name}
            avatarUrl={viewer.avatarUrl}
            profileStyle={viewer.profileStyle ?? undefined}
            isMe
            isPublic={false}
            canRead
            active
            composerOnly
            adapter={wallAdapter}
            onPublished={() => {
              timeline.current?.scrollTo({ left: 0, top: 0 });
              void reload();
            }}
          />
          <p className="yk-feed-publish-note">
            {t(
              scope === "everyone"
                ? "publicPostsNotice"
                : "postsAppearHereOnYourWallAndInYourFriends"
            )}
          </p>
        </div>
      )}
      <div
        className="yk-feed-timeline"
        ref={timeline}
        tabIndex={0}
        aria-label={t(
          scope === "everyone" ? "everyoneWallPosts" : "friendsWallPosts"
        )}
        aria-busy={busy}
      >
        {error && (
          <p role="alert" className="yk-feed-empty">
            {error === "refreshFailed" ? t("refreshFailed") : error}
          </p>
        )}
        {busy && !page.items.length && (
          <p role="status" className="yk-feed-empty">
            {t("loadingYourTimeline")}
          </p>
        )}
        {!busy && !error && !page.items.length && (
          <div className="yk-feed-empty">
            <h3>
              {t(
                scope === "everyone"
                  ? "publicEmptyTitle"
                  : "yourTimelineStartsWithYourFriends"
              )}
            </h3>
            <p>
              {t(
                scope === "everyone"
                  ? "publicEmptyHint"
                  : "shareAPostOnYourWallOrAddFriendsTo"
              )}
            </p>
            {scope === "friends" && (
              <Link href="/friends">
                {t("findFriends")}
                <span aria-hidden="true">↗</span>
              </Link>
            )}
          </div>
        )}
        {page.items.slice(0, 10).map(post => {
          const wall = `/profile/${encodeURIComponent(post.author.id)}?tab=wall`;
          const destination =
            scope === "everyone" ? publicPostHref(post) : wall;
          const text = post.text && <WallMentionText text={post.text} />;
          const avatar = (
            <Link
              href={wall}
              aria-label={t("viewPlayerWall", { player: post.author.name })}
              className="yk-feed-avatar"
            >
              <StyledPlayerAvatar
                name={post.author.name}
                image={post.author.avatarUrl ?? undefined}
                cosmetics={post.author.profileStyle}
                size={38}
              />
            </Link>
          );
          const byline = (
            <header>
              <Link
                href={wall}
                className="yk-feed-author"
                title={post.author.name}
              >
                <StyledPlayerName
                  name={post.author.name}
                  playerId={post.author.id}
                  cosmetics={post.author.profileStyle ?? undefined}
                />
              </Link>
              <span aria-hidden="true">·</span>
              <time dateTime={post.createdAt}>
                {i18nEnabled() && !hydrated
                  ? "…"
                  : new Date(post.createdAt).toLocaleString(
                      i18nEnabled() && locale === "fr" ? "fr-FR" : "en-US",
                      {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit"
                      }
                    )}
              </time>
            </header>
          );
          const attachment = (post.hasMedia || post.gifUrl) && (
            <Link
              href={destination}
              className="yk-feed-media-preview"
              aria-label={t("viewPlayerPost", {
                player: post.author.name
              })}
            >
              <img
                src={
                  post.hasMedia
                    ? `/api/profile-wall/media/${post.id}`
                    : post.gifUrl!
                }
                alt={post.gifUrl ? t("sharedGif") : t("sharedImage")}
                loading="lazy"
                decoding="async"
                className="yk-feed-media"
              />
              <span className="yk-feed-media-kind" aria-hidden="true">
                {t(post.gifUrl ? "gifKind" : "imageKind")}
              </span>
            </Link>
          );
          return (
            <article
              className="yk-feed-post"
              key={post.id}
              data-feed-post={post.id}
              data-has-media={Boolean(post.hasMedia || post.gifUrl)}
            >
              {avatar}
              <div className="yk-feed-post-content">
                {byline}
                {attachment}
                {text && <p className="yk-feed-text">{text}</p>}
                <HomeFeedActions
                  post={post}
                  adapter={interactions}
                  originalPost={
                    <article className="yk-thread-post">
                      {avatar}
                      {byline}
                      {text && <p>{text}</p>}
                      {attachment}
                    </article>
                  }
                />
                <Link href={destination} className="yk-feed-wall-link">
                  {t(scope === "everyone" ? "viewPost" : "viewWall")}
                  <span aria-hidden="true">↗</span>
                </Link>
              </div>
            </article>
          );
        })}
        {scope === "friends" && !page.next && page.items.length > 0 && (
          <p className="yk-feed-end">{t("youReAllCaughtUp")}</p>
        )}
      </div>
    </section>
  );
}
