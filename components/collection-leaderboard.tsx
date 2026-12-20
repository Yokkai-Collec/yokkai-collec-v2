"use client";
import { useTranslations, useFormatter } from "next-intl";

import { socialErrorKey as gameErrorKey } from "@/i18n/social-messages";
import Link from "next/link";
import { RankingHeader } from "./leaderboard-layout";
import { ScorePanel, ScoreRules } from "./collection-score-panel";
import css from "./collection-score.module.css";
import { RankingGoal, RankingTrend } from "@/components/ranking-progress";
import { useRankingPlayerPreview } from "@/components/ranking-player-preview";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from "react";
import { Button } from "@/components/ui";
import { StyledPlayerAvatar } from "@/components/styled-player-avatar";
import { StyledPlayerName } from "@/components/styled-player-name";
import {
  LeaderboardStatIcon,
  LeaderboardRarityBadge,
  LeaderboardStats
} from "@/components/leaderboard-stats";
import { getCollectionLeaderboard } from "@/lib/leaderboard/client";
import type { CollectionLeaderboard } from "@/lib/leaderboard/shared";

type LeaderboardRequest = {
  offset: number;
  query: string;
  friendsOnly: boolean;
};

function Trophy() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
    >
      <path d="M8 3h8v6a4 4 0 0 1-8 0V3ZM8 5H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4M12 13v5m-4 3h8m-7-3h6v3H9z" />
    </svg>
  );
}

export function CollectionLeaderboardView({
  userId,
  embedded = false,
  navigation,
  fetchRanking = getCollectionLeaderboard
}: {
  userId: string;
  embedded?: boolean;
  navigation?: ReactNode;
  fetchRanking?: typeof getCollectionLeaderboard;
}) {
  const playerPreview = useRankingPlayerPreview();
  const tPr4 = useTranslations();
  const fmt = useFormatter();
  const number = fmt.number;
  const [data, setData] = useState<CollectionLeaderboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [friendsOnly, setFriendsOnly] = useState(embedded);
  const request = useRef(0);
  const lastRequest = useRef<LeaderboardRequest>({
    offset: 0,
    query: "",
    friendsOnly: embedded
  });
  const load = useCallback(
    async (options: LeaderboardRequest) => {
      const current = ++request.current;
      lastRequest.current = options;
      setLoading(true);
      setError("");
      try {
        let next = await fetchRanking(
          options.offset,
          options.query,
          options.friendsOnly
        );
        // Holdings/visibility can change between pages. Recover from a removed last page.
        if (
          options.offset > 0 &&
          !next.entries.length &&
          current === request.current
        ) {
          lastRequest.current = { ...options, offset: 0 };
          next = await fetchRanking(0, options.query, options.friendsOnly);
        }
        if (current === request.current) setData(next);
      } catch (reason) {
        if (current === request.current)
          setError(gameErrorKey(reason, "socialUi.leaderboardFailed"));
      } finally {
        if (current === request.current) setLoading(false);
      }
    },
    [fetchRanking]
  );
  useEffect(() => {
    let active = true;
    const current = ++request.current;
    // Only the completed external request updates state on initial mount.
    lastRequest.current = { offset: 0, query: "", friendsOnly: embedded };
    void fetchRanking(0, "", embedded)
      .then(next => {
        if (active && current === request.current) setData(next);
      })
      .catch(reason => {
        if (active && current === request.current)
          setError(gameErrorKey(reason, "socialUi.leaderboardFailed"));
      })
      .finally(() => {
        if (active && current === request.current) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [userId, embedded, fetchRanking]);

  const [showScore, setShowScore] = useState(false);
  const scoreOpen = showScore && !!data && !error;
  const mine = data?.mine;
  const myCounts = data?.cardCounts?.[userId];
  const Root = embedded ? "section" : "main";
  const Subheading = embedded ? "h3" : "h2";
  return (
    <Root
      onClickCapture={playerPreview.onClickCapture}
      id={embedded ? undefined : "main-content"}
      className={`${css.root} yk-leaderboard${embedded ? " yk-leaderboard-social" : ""}`}
      aria-labelledby="leaderboard-title"
    >
      <div className={css.layout}>
        <div className={css.header}>
          <RankingHeader
            embedded={embedded}
            id="leaderboard-title"
            title={tPr4("socialUi.collectionLeaderboard")}
            refreshLabel={tPr4("socialUi.refreshScores")}
            onRefresh={() => void load(lastRequest.current)}
            loading={loading}
          >
            {navigation}
          </RankingHeader>
        </div>
        <div className={css.intro}>
          <section
            className={css.overview}
            aria-label={tPr4("socialUi.yourCollectionScore")}
          >
            <button
              type="button"
              className={css.scoreToggle}
              aria-expanded={scoreOpen}
              aria-controls="personal-score"
              disabled={!data || !!error}
              onClick={() => setShowScore(open => !open)}
            >
              <Trophy />
              <span>{tPr4("socialUi.scoring.score")}</span>
              <strong>
                {mine ? number(mine.score) : "—"}
                <small> {tPr4("socialUi.points")}</small>
              </strong>
            </button>
            <div className={css.rank}>
              <p>
                {!mine ? (
                  error ? (
                    tPr4("socialUi.yourScoreIsCurrentlyUnavailable")
                  ) : (
                    tPr4("socialUi.loadingYourCollectionScore")
                  )
                ) : !mine.isPublic ? (
                  tPr4("socialUi.privateProfileYourScoreIsVisibleOnly")
                ) : mine.position ? (
                  <>
                    <span className="sr-only">
                      {tPr4("socialUi.collectionRank", {
                        position: mine.position,
                        count: data!.rankedPlayers
                      })}
                    </span>
                    <span aria-hidden="true">
                      <strong>
                        {tPr4("socialUi.rank", { position: mine.position })}
                      </strong>
                      {" / "}
                      {number(data!.rankedPlayers)}
                    </span>
                  </>
                ) : (
                  tPr4("socialUi.collectYourFirstCardToEnterThe")
                )}
              </p>
              {!loading && data && (
                <RankingTrend
                  inCard
                  initialState={
                    mine?.isPublic === false
                      ? "private"
                      : mine?.position
                        ? "pending"
                        : "unranked"
                  }
                  history={data.history?.[userId]}
                />
              )}
              {mine && !mine.isPublic && (
                <Link href="/settings">
                  {tPr4("socialUi.manageProfilePrivacy")}
                </Link>
              )}
            </div>
            {mine && (
              <dl className="yk-leaderboard-counts">
                {(["sr", "ssr", "lr"] as const).map(rarity => (
                  <div key={rarity} data-stat={rarity}>
                    <dt>
                      <LeaderboardRarityBadge rarity={rarity.toUpperCase()} />
                      <span className="sr-only"> {tPr4("socialUi.cards")}</span>
                    </dt>
                    <dd>{myCounts ? number(myCounts[rarity]) : "—"}</dd>
                  </div>
                ))}
                <div data-stat="infinity">
                  <dt>
                    <LeaderboardStatIcon kind="infinity" />
                    Infinity
                  </dt>
                  <dd>{myCounts ? number(myCounts.infinity) : "—"}</dd>
                </div>
                <div data-stat="shiny">
                  <dt>
                    <LeaderboardStatIcon kind="shiny" />
                    Shiny
                  </dt>
                  <dd>{myCounts ? number(myCounts.shiny) : "—"}</dd>
                </div>
                {data?.diamondPoints && (
                  <div className={css.diamondCount}>
                    <dt>
                      <span className={css.gem} aria-hidden="true" />
                      {tPr4("socialUi.scoring.diamond")}
                    </dt>
                    <dd>{number(mine.diamondCount ?? 0)}</dd>
                  </div>
                )}
              </dl>
            )}
          </section>
        </div>
        <ScoreRules unit={data?.diamondPoints ?? 0} embedded={embedded} />
        <div className={css.content}>
          <div id="personal-score" hidden={!scoreOpen}>
            {scoreOpen && data && (
              <ScorePanel data={data} embedded={embedded} />
            )}
          </div>
          {!loading && data && !error && !data.query && (
            <RankingGoal
              kind="collection"
              userId={userId}
              mine={data.mine}
              entries={data.entries}
            />
          )}
          <div className={`${css.board} ${css.withStats}`}>
            <section
              className="yk-leaderboard-board"
              aria-labelledby="collectors-title"
              aria-busy={loading}
            >
              <div className="yk-leaderboard-section-heading">
                <Subheading id="collectors-title">
                  {friendsOnly
                    ? tPr4("socialUi.friendsLeaderboard")
                    : tPr4("socialUi.top100Collectors")}
                </Subheading>
              </div>
              <p className="yk-leaderboard-note">
                {friendsOnly
                  ? tPr4("socialUi.youAndYourFriendsOrderedByGlobal")
                  : tPr4("socialUi.publicProfilesOnlyEqualScoresShareThe")}
              </p>
              <div className={css.tools}>
                <div
                  className="yk-leaderboard-scopes"
                  role="group"
                  aria-label={tPr4("socialUi.leaderboardView")}
                >
                  <Button
                    variant="secondary"
                    aria-pressed={!friendsOnly}
                    onClick={() => {
                      setFriendsOnly(false);
                      void load({ offset: 0, query, friendsOnly: false });
                    }}
                  >
                    {tPr4("socialUi.top100")}
                  </Button>
                  <Button
                    variant="secondary"
                    aria-pressed={friendsOnly}
                    onClick={() => {
                      setFriendsOnly(true);
                      void load({ offset: 0, query, friendsOnly: true });
                    }}
                  >
                    {tPr4("catalogueUi.friends")}
                  </Button>
                </div>
                <form
                  className="yk-leaderboard-search"
                  onSubmit={event => {
                    event.preventDefault();
                    void load({ offset: 0, query, friendsOnly });
                  }}
                >
                  <label htmlFor="leaderboard-player-search">
                    {tPr4("socialUi.findAPlayer")}
                  </label>
                  <div>
                    <input
                      id="leaderboard-player-search"
                      type="search"
                      maxLength={64}
                      value={query}
                      placeholder={tPr4("socialUi.searchByUsername")}
                      aria-describedby="leaderboard-search-help"
                      onChange={event => setQuery(event.target.value)}
                    />
                    <Button type="submit" variant="secondary">
                      {tPr4("socialUi.search")}
                    </Button>
                    {(query || data?.query) && (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setQuery("");
                          void load({ offset: 0, query: "", friendsOnly });
                        }}
                      >
                        {tPr4("profileUi.clearSearch")}
                      </Button>
                    )}
                  </div>
                  <p id="leaderboard-search-help">
                    {friendsOnly
                      ? tPr4("socialUi.searchYourRankedFriendsByUsername")
                      : tPr4(
                          "socialUi.searchAllRankedPlayersIncludingOutsideThe"
                        )}
                  </p>
                </form>
              </div>
              {error && (
                <div className="yk-leaderboard-message" role="alert">
                  <p>{tPr4(error)}</p>
                  <Button
                    variant="secondary"
                    onClick={() => void load(lastRequest.current)}
                    disabled={loading}
                  >
                    {tPr4("packs.tryAgain")}
                  </Button>
                </div>
              )}
              {loading && (
                <p className="yk-leaderboard-loading" role="status">
                  {tPr4("socialUi.updatingCollectionScores")}
                </p>
              )}
              {loading && (
                <div className="yk-leaderboard-skeleton" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map(i => (
                    <span key={i} />
                  ))}
                </div>
              )}
              {data && !loading && !error && (
                <>
                  <p className="yk-leaderboard-results" role="status">
                    {tPr4("socialUi.collectionResults", {
                      count: data.total,
                      query: data.query,
                      scope: data.query
                        ? "search"
                        : data.friendsOnly
                          ? "friends"
                          : "top"
                    })}
                  </p>
                  <ol
                    className="yk-leaderboard-list"
                    aria-label={tPr4("socialUi.collectorsRankedByScore")}
                  >
                    {data.entries.map(entry => (
                      <li
                        key={entry.userId}
                        className={`${entry.userId === userId ? "is-you" : ""} ${entry.position <= 3 ? "is-podium" : ""}`}
                      >
                        <span
                          className="yk-leaderboard-position"
                          aria-label={tPr4("socialUi.rank", {
                            position: entry.position
                          })}
                        >
                          #{number(entry.position)}
                        </span>
                        <Link
                          href={`/profile/${encodeURIComponent(entry.pseudo)}`}
                          className="yk-leaderboard-player"
                        >
                          <StyledPlayerAvatar
                            cosmetics={data.profileStyles?.[entry.userId]}
                            name={entry.pseudo}
                            image={entry.avatarUrl ?? undefined}
                            size={42}
                          />
                          <span>
                            <strong>
                              <StyledPlayerName
                                name={entry.pseudo}
                                playerId={entry.userId}
                                cosmetics={data.profileStyles?.[entry.userId]}
                              />
                              {entry.userId === userId && (
                                <RankingTrend
                                  compact
                                  initialState="pending"
                                  history={data.history?.[entry.userId]}
                                />
                              )}
                              {entry.userId === userId && (
                                <small> {tPr4("homeLeaderboard.you")}</small>
                              )}
                              {entry.isFriend && (
                                <small className="yk-leaderboard-friend">
                                  {tPr4("socialUi.friend")}
                                </small>
                              )}
                            </strong>
                            <LeaderboardStats
                              counts={data.cardCounts?.[entry.userId]}
                              diamondCount={entry.diamondCount}
                            />
                          </span>
                        </Link>
                        <span className="yk-leaderboard-points">
                          <strong>{number(entry.score)}</strong>
                          <small>{tPr4("socialUi.points")}</small>
                        </span>
                      </li>
                    ))}
                  </ol>
                  {!data.entries.length && !loading && !error && (
                    <p className="yk-leaderboard-message">
                      {data.query
                        ? tPr4(
                            "socialUi.noRankedPlayersFoundTryAnotherUsername"
                          )
                        : data.friendsOnly
                          ? tPr4("socialUi.noRankedFriendsYetFriendsWithPublic")
                          : tPr4("socialUi.noRankedCollectionsYetCollectACard")}
                    </p>
                  )}
                  {data.total > data.limit && (
                    <nav
                      aria-label={tPr4("socialUi.leaderboardPages")}
                      className="yk-leaderboard-pagination"
                    >
                      <Button
                        variant="secondary"
                        disabled={loading || data.offset === 0}
                        onClick={() =>
                          void load({
                            offset: Math.max(0, data.offset - data.limit),
                            query: data.query,
                            friendsOnly: data.friendsOnly
                          })
                        }
                      >
                        {tPr4("settingsUi.previous")}
                      </Button>
                      <span>
                        {tPr4("socialUi.page", {
                          page: Math.floor(data.offset / data.limit) + 1,
                          total: Math.ceil(data.total / data.limit)
                        })}
                      </span>
                      <Button
                        variant="secondary"
                        disabled={
                          loading || data.offset + data.limit >= data.total
                        }
                        onClick={() =>
                          void load({
                            offset: data.offset + data.limit,
                            query: data.query,
                            friendsOnly: data.friendsOnly
                          })
                        }
                      >
                        {tPr4("packs.next")}
                      </Button>
                    </nav>
                  )}
                </>
              )}
            </section>
          </div>
        </div>
      </div>
      {playerPreview.preview}
    </Root>
  );
}
