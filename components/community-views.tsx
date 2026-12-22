"use client";
import {
  BrowseFooter,
  CardPagination,
  CataloguePageSize,
  useWishlistPagination
} from "@/components/browse-footer";
import { CommerceGate } from "@/components/commerce-access";
import { MemberStar } from "@/components/loyalty";
import { CardOwnerList } from "@/components/card-owner-list";
import { EventsHub } from "@/components/events-hub";
import { CardRequests } from "@/components/market-requests";
import { ExploreNavigation } from "@/components/explore-navigation";
import { MysteryAuctionTile } from "@/components/mystery-auction";
import { CardFranchise } from "@/components/card-franchise";
import { PlayerTitle } from "@/components/player-title";
import { EmojiReactionPicker } from "@/components/emoji-reaction-picker";
import { reactionEmoji } from "@/lib/ui/reaction-emojis";
import { insertMessageEmoji } from "@/lib/ui/message-emoji";
import { StyledPlayerAvatar } from "@/components/styled-player-avatar";
import type { PlayerPreviewAdapter } from "@/components/player-profile-preview";
import { AuctionMessageText } from "@/components/auction-message-text";
import { gameErrorKey } from "@/i18n/game-messages";
import { useTranslations, useFormatter, useLocale } from "next-intl";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Suspense,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode
} from "react";
import { animation } from "@/lib/ui/animations";
import {
  remaining,
  buildAuctionLists,
  presentAuction
} from "@/lib/ui/auction-presentation";
import { cardCosmeticFinish, cosmeticNameId } from "@/lib/ui/card-cosmetics";
import {
  getCataloguePage,
  getGameInfo,
  invalidatePlayerSnapshots,
  type Card,
  type CollectedCard,
  type Rarity
} from "@/lib/data/cards";
import {
  getShinyCataloguePage,
  type CatalogueResultCard
} from "@/lib/data/shiny-catalogue";
import { useCatalogueGrid } from "@/components/use-catalogue-grid";
import { CatalogueShinyToggle } from "@/components/catalogue-shiny-toggle";
import { cardRarityLabel } from "@/lib/ui/card-rarity-label";
import { getProfileEditorCollection } from "@/lib/data/profile";
import { useNotificationItems, Topbar } from "@/components/topbar";
import { Avatar, Button, Karas, Modal, StatusPill } from "@/components/ui";
import { YokaiCard, GRID_CARD_IMAGE_SIZES } from "@/components/yokai-card";
import { CardShell } from "@/components/card-shell";
import { MarketFilterPanel } from "@/components/market-filter-panel";
import { CardReportButton } from "@/components/card-report-button";
import { GifPicker, type GifChoice } from "@/components/gif-picker";
import { useMarketClock } from "@/lib/ui/market-clock";
import { startVisiblePolling } from "@/lib/ui/visible-polling";
import {
  marketLabelKeys as labelKeys,
  marketEmptyStates as marketEmptyStateKeys
} from "@/lib/ui/market-labels";
import { useMarketSort } from "@/lib/ui/market-sort";
import {
  readMarketReturn,
  rememberMarketReturn,
  restoreMarketScroll,
  type MarketReturn
} from "@/lib/ui/market-return";
import {
  auctionReconciliationScopes,
  cancelAuction,
  getAuction,
  getAuctionChat,
  MARKET_MAX_ITEMS,
  MARKET_PAGE_SIZE,
  type MarketQuery,
  type MarketPage,
  placeBid,
  sendAuctionChatMessage,
  toggleWatch,
  type AuctionData,
  type AuctionDetail
} from "@/lib/data/market";
import { subscribePlayerSnapshotInvalidation } from "@/lib/data/player-state";
import { TradesPanel } from "@/components/trades";
import type { ModerationAdapter, ReportInput } from "@/lib/data/moderation";
import { PlayerModeration } from "@/components/player-moderation";
import { FriendsPanel } from "@/components/friends";
import dynamic from "next/dynamic";
import {
  getCardDiscovery as liveGetCardDiscovery,
  getWishlist,
  toggleWishlist as liveToggleWishlist,
  type CardDiscovery,
  type WishlistCard
} from "@/lib/data/wishlist";
import { markNotificationRead } from "@/lib/data/notifications";
import { useNotificationFeed } from "@/hooks/use-notification-feed";
import { matchesCardSearch, toggleFilterValue } from "@/lib/ui/card-search";
import {
  FilterGroup,
  FilterSection as CatalogueFilterSection,
  FilterResetIcon,
  FilterSearchIcon,
  RarityChips
} from "@/components/collection-filters";

const MysteryAuctionStage = dynamic(() =>
  import("@/components/mystery-auction-stage").then(
    module => module.MysteryAuctionStage
  )
);
const MysteryAuctionLeader = dynamic(() =>
  import("@/components/mystery-auction-stage").then(
    module => module.MysteryAuctionLeader
  )
);
const MysteryAuctionHistory = dynamic(
  () => import("@/components/mystery-auction-history")
);
const AuctionStatus = dynamic(() =>
  import("@/components/auction-outcome").then(module => module.AuctionStatus)
);
const AuctionOutcome = dynamic(() => import("@/components/auction-outcome"));
const MarketListings = dynamic(() =>
  import("@/components/market-listings").then(m => m.MarketListingsRoute)
);

const ProfileExperience = dynamic(
  () => import("@/components/profile").then(module => module.ProfileExperience),
  {
    loading: function ProfileLoading() {
      const tLoading = useTranslations("profileUi");
      return <p role="status">{tLoading("loadingProfile")}</p>;
    }
  }
);

export type CommunityScreen =
  | "profile"
  | "friends"
  | "feed"
  | "market"
  | "auction"
  | "trades"
  | "search"
  | "wishlist"
  | "events";
const headings = {
  profile: ["Collector", "My profile"],
  friends: ["Between collectors", "Social"],
  market: ["The auction house", "Market"],
  auction: ["Market · Auction", "Auction details"],
  trades: ["Between collectors", "Trades"],
  search: ["Every card in the game", "Catalog"],
  wishlist: ["Cards you're looking for", "My wishlist"]
};
function Unavailable({ children }: { children: ReactNode }) {
  return (
    <div role="status" className="yk-empty-state">
      <span
        aria-hidden="true"
        className="font-display text-3xl text-accent-gold"
      >
        ✦
      </span>
      <p className="mt-4 max-w-md text-sm leading-6 text-ink-2">{children}</p>
    </div>
  );
}

const catalogueRarityText: Record<Rarity, string> = {
  C: "text-rarity-c",
  R: "text-rarity-r",
  SR: "text-rarity-sr",
  SSR: "text-rarity-ssr",
  LR: "text-rarity-lr"
};

export type CatalogueCardAdapter = {
  get: typeof liveGetCardDiscovery;
  toggle: typeof liveToggleWishlist;
  report?: (
    cardId: string,
    reason: import("@/lib/data/card-reports").CardReportReason
  ) => Promise<void>;
};
export function CatalogueCardModal({
  selected,
  onClose,
  onWishlistChange,
  adapter
}: {
  selected: CatalogueResultCard | null;
  onClose: () => void;
  onWishlistChange?: (cardId: string, wishlisted: boolean) => void;
  adapter?: CatalogueCardAdapter;
}) {
  const tError = useTranslations();
  const tv = useTranslations("catalogueUi");
  const getCardDiscovery = adapter?.get ?? liveGetCardDiscovery;
  const toggleWishlist = adapter?.toggle ?? liveToggleWishlist;
  const [discovery, setDiscovery] = useState<{
    key: string;
    detail?: CardDiscovery;
    error?: string;
  }>();
  const [busy, setBusy] = useState(false);
  const selectionKey = selected
    ? `${selected.id}:${selected.shiny ? "shiny" : "normal"}`
    : undefined;
  const detail =
    selectionKey && discovery?.key === selectionKey
      ? discovery.detail
      : undefined;
  const error =
    selectionKey && discovery?.key === selectionKey
      ? discovery.error
      : undefined;
  useEffect(() => {
    if (!selected) return;
    let active = true;
    const cardId = selected.id;
    const key = selectionKey!;
    void getCardDiscovery(cardId, 0, 12, !!selected.shiny).then(
      value => {
        if (active) setDiscovery({ key, detail: value });
      },
      e => {
        if (active)
          setDiscovery({
            key,
            error:
              e instanceof Error
                ? gameErrorKey(e)
                : "catalogueUi.detailsUnavailable"
          });
      }
    );
    return () => {
      active = false;
    };
  }, [selected, selectionKey, getCardDiscovery]);
  async function toggle() {
    if (!selected || busy) return;
    const key = selectionKey!;
    setBusy(true);
    setDiscovery(current =>
      current?.key === key ? { ...current, error: undefined } : current
    );
    try {
      const wishlisted = await toggleWishlist(selected.id);
      setDiscovery(current =>
        current?.key === key && current.detail
          ? { ...current, detail: { ...current.detail, wishlisted } }
          : current
      );
      onWishlistChange?.(selected.id, wishlisted);
    } catch (e) {
      setDiscovery({
        key,
        detail,
        error:
          e instanceof Error
            ? gameErrorKey(e)
            : "catalogueUi.couldntCompleteThisAction"
      });
    } finally {
      setBusy(false);
    }
  }
  async function moreOwners() {
    if (!selected || !detail) return;
    const key = selectionKey!;
    try {
      const next = await getCardDiscovery(
        selected.id,
        detail.owners.length,
        12,
        !!selected.shiny
      );
      setDiscovery({
        key,
        detail: { ...next, owners: [...detail.owners, ...next.owners] }
      });
    } catch (e) {
      setDiscovery({
        key,
        detail,
        error:
          e instanceof Error ? gameErrorKey(e) : "catalogueUi.ownersUnavailable"
      });
    }
  }
  const reserve = detail?.blackMarketReserve;
  const friendOwners = detail?.owners.filter(owner => owner.isFriend) ?? [];
  const otherOwners = detail?.owners.filter(owner => !owner.isFriend) ?? [];
  return (
    <Modal
      open={!!selected}
      onClose={onClose}
      title={selected?.name ?? tv("cardDetails")}
      className="yk-catalogue-detail-modal"
    >
      {selected && (
        <div className="yk-detail-grid">
          <div className="yk-detail-art">
            <YokaiCard {...selected} />
          </div>
          <div className="flex min-w-0 flex-col">
            <p className="text-sm text-ink-2">
              {selected.category} ·{" "}
              {cardRarityLabel(
                selected.rarity,
                selected.shiny,
                selected.isEvolved
              )}
            </p>
            <CardFranchise
              card={selected}
              className="mt-2 block text-sm text-ink-3"
            />
            <p className="mt-7 text-xs text-ink-3">{tv("marketValue")}</p>
            {detail?.marketValue != null ? (
              <Karas
                amount={Math.round(detail.marketValue)}
                className="mt-2 w-fit max-w-full self-start text-xl"
              />
            ) : (
              <p className="mt-2 text-sm text-ink-3">{tv("noSalesRecorded")}</p>
            )}
            {detail?.activeAuctionId ? (
              <Link
                className="yk-button mt-5 flex w-full justify-center"
                href={`/market/${detail.activeAuctionId}`}
              >
                {tv("viewAuction")}
              </Link>
            ) : null}
            {!adapter && (
              <CardRequests
                key={`${selected.id}:${selected.shiny}`}
                card={selected}
              />
            )}
            <Button
              variant="secondary"
              disabled={!detail || busy}
              className="mt-3 w-full"
              onClick={() => void toggle()}
            >
              {detail?.wishlisted
                ? tv("removeFromMyWishlist")
                : tv("addToMyWishlist")}
            </Button>
            <CardReportButton
              cardId={selected.id}
              cardName={selected.name}
              className="mt-3 w-full"
              sendReport={adapter?.report}
            />
            {error && (
              <p role="alert" className="mt-3 text-sm text-danger">
                {tError(gameErrorKey(error))}
              </p>
            )}
            <section className="yk-catalogue-owners">
              <h3 className="font-display text-sm">
                {tv("currentOwners")}
                {detail ? `(${detail.ownerCount + (reserve ? 1 : 0)})` : ""}
              </h3>
              {reserve || detail?.owners.length ? (
                <div className="yk-catalogue-owner-columns">
                  <CardOwnerList title={tv("friends")} owners={friendOwners} />
                  <CardOwnerList
                    title={tv("otherPlayers")}
                    owners={otherOwners}
                    reserve={reserve}
                  />
                </div>
              ) : detail ? (
                <p>{tv("noCurrentOwners")}</p>
              ) : (
                <p>{tv("loading")}</p>
              )}
              {detail && detail.owners.length < detail.ownerCount ? (
                <Button
                  variant="secondary"
                  className="mt-3 w-full"
                  onClick={() => void moreOwners()}
                >
                  {tv("showMore")}
                </Button>
              ) : null}
            </section>
          </div>
        </div>
      )}
    </Modal>
  );
}
// View models receive display values from their eventual API adapters. No prices,
// minimum bids, durations, balances or auction rules are computed in these views.
export type AuctionPresentation = {
  sellerProBadgeOverride?: boolean | null;
  sellerProBadgeMonth?: number | null;
  sellerProStreak?: number | null;
  sellerProMonths?: number | null;
  isBlackMarket?: boolean;
  isMystery?: boolean;
  mysteryHidden?: boolean;
  mysteryLrChance?: number | null;
  mysteryMisses?: number | null;
  id: string;
  ownedCount?: number;
  card: AuctionData["card"];
  amount: number;
  remaining: string;
  remainingSeconds: number;
  bidSyncing?: boolean;
  seller: string;
  sellerId?: string | null;
  sellerAvatarUrl?: string | null;
  bids: number;
  popularity?: number;
  status?: "leading" | "outbid" | "mine" | "won" | "lost" | "sold" | "unsold";
  wishlist?: boolean;
  finished?: boolean;
  endsAt?: string;
  buyer?: string;
  winner?: string;
  marketValue?: number;
  balance?: number;
  nextBid?: number;
  minimumBid?: number;
  bidIncrement?: number;
  nextLateIncrement?: number;
  extensionMinutes?: number;
  progress?: number;
  antiSnipeMessage?: string;
  extended?: boolean;
  history?: {
    proBadgeOverride?: boolean | null;
    proBadgeMonth?: number | null;
    proStreak?: number | null;
    proMonths?: number | null;
    id: string;
    name: string;
    avatarUrl?: string | null;
    time: string;
    createdAt?: string;
    amount: number;
    mine?: boolean;
  }[];
};
const urgencyClass = (seconds: number) =>
  seconds < 300
    ? "yk-urgency-critical"
    : seconds < 3600
      ? "yk-urgency-soon"
      : "";
const formatEndDate = (endsAt?: string, locale = "en-US") =>
  endsAt
    ? new Date(endsAt).toLocaleDateString(locale, {
        month: "short",
        day: "numeric",
        year: "numeric"
      })
    : "";
function HourglassIcon() {
  return (
    <svg
      aria-hidden="true"
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M6 3h12M6 21h12M7 3c0 5 10 5 10 9s-10 4-10 9M17 3c0 5-10 5-10 9s10 4 10 9" />
    </svg>
  );
}
function WatchButton({
  watched,
  onToggle,
  className = ""
}: {
  watched?: boolean;
  onToggle?: () => Promise<void>;
  className?: string;
}) {
  const t = useTranslations();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      aria-pressed={!!watched}
      disabled={!onToggle || busy}
      aria-label={
        watched ? t("profileUi.unwatchAuction") : t("profileUi.watchAuction")
      }
      className={`yk-watch-button ${watched ? "yk-watching" : ""} ${className}`}
      onClick={async () => {
        if (!onToggle || busy) return;
        setBusy(true);
        try {
          await onToggle();
        } finally {
          setBusy(false);
        }
      }}
    >
      <svg
        aria-hidden="true"
        width="15"
        height="15"
        viewBox="0 0 24 24"
        fill={watched ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      >
        <path d="M12 20s-7-4.35-7-10a4 4 0 0 1 7-2.65A4 4 0 0 1 19 10c0 5.65-7 10-7 10Z" />
      </svg>
      <span className="yk-watch-label">
        {watched ? t("profileUi.watching") : t("profileUi.watch")}
      </span>
    </button>
  );
}
function LotClock({
  end,
  initial,
  labelId,
  label
}: {
  end: string;
  initial: string;
  labelId: string;
  label: string;
}) {
  const now = useMarketClock();
  const left = now ? remaining(end, now) : undefined;
  const text = left?.text ?? initial;
  return (
    <span className={"yk-market-timer " + urgencyClass(left?.seconds ?? 0)}>
      <HourglassIcon />
      {text}
      <span className="sr-only" id={labelId}>
        {label.replace("{clock}", text)}
      </span>
    </span>
  );
}
function AuctionTile({ auction: a }: { auction: AuctionPresentation }) {
  const tm = useTranslations("market");
  const tb = useTranslations("blackMarket");
  const locale = useLocale();
  const format = useFormatter();
  const seller = a.isBlackMarket ? tb("seller") : a.seller;
  const formatKaras = (amount: number) => format.number(amount) + " Karas";
  const outcome =
    a.finished &&
    (a.status === "won" || a.status === "sold" || a.status === "unsold")
      ? a.status
      : undefined;
  const ended = formatEndDate(a.endsAt, locale);
  const showBids = a.isBlackMarket && !a.finished;
  const labelId = showBids && a.endsAt ? "lot-label-" + a.id : undefined;
  const label = tm("viewAuction", {
    name: a.mysteryHidden ? tm("mysteryTitle") : a.card.name,
    details:
      outcome === "won"
        ? tm("wonDetails", { amount: formatKaras(a.amount), date: ended })
        : outcome === "sold"
          ? tm(a.buyer ? "soldBuyerDetails" : "soldDetails", {
              amount: formatKaras(a.amount),
              buyer: a.buyer ?? "",
              date: ended
            })
          : outcome === "unsold"
            ? tm("unsoldDetails", { date: ended })
            : showBids
              ? tb("liveDetails", {
                  amount: formatKaras(a.amount),
                  remaining: labelId ? "{clock}" : a.remaining,
                  count: a.bids
                })
              : tm(a.finished ? "endedDetails" : "liveDetails", {
                  amount: formatKaras(a.amount),
                  remaining: a.remaining
                })
  });
  if (a.mysteryHidden) return <MysteryAuctionTile auction={a} label={label} />;
  return (
    <li
      data-market-auction={a.id}
      className={
        outcome ? "yk-market-tile yk-market-tile-ended" : "yk-market-tile"
      }
    >
      <CardShell>
        <Link
          href={`/market/${a.id}`}
          className="yk-market-tile-link"
          aria-label={labelId ? undefined : label}
          aria-labelledby={labelId}
          prefetch={a.isBlackMarket ? false : undefined}
        >
          <YokaiCard
            {...a.card}
            imageSizes={a.isBlackMarket ? GRID_CARD_IMAGE_SIZES : "100vw"}
          />
        </Link>
      </CardShell>
      <Link
        href={`/market/${a.id}`}
        className="yk-market-tile-link"
        tabIndex={-1}
        prefetch={a.isBlackMarket ? false : undefined}
        aria-labelledby={labelId}
        aria-label={labelId ? undefined : label}
      >
        <div className="yk-market-tile-meta">
          {a.isMystery ? (
            <span className="yk-market-seller">{tm("mysteryTitle")}</span>
          ) : showBids ? (
            <span
              className="yk-black-market-bids"
              data-has-bids={a.bids > 0 || undefined}
            >
              {tb("bidCount", { count: a.bids })}
            </span>
          ) : outcome ? (
            <span className="yk-market-outcome truncate">
              {outcome === "won"
                ? tm("boughtFrom", { name: seller })
                : outcome === "unsold"
                  ? tm("returned")
                  : a.buyer
                    ? tm("soldTo", { name: a.buyer })
                    : tm("sold")}
            </span>
          ) : (
            <span className="yk-market-seller">
              <Avatar
                name={seller}
                image={
                  a.isBlackMarket ? undefined : (a.sellerAvatarUrl ?? undefined)
                }
                size={26}
              />
              <span className="truncate">{seller}</span>
            </span>
          )}
          {(a.ownedCount ?? 0) > 0 && (
            <span className="yk-market-owned">
              <svg aria-hidden="true" viewBox="0 0 16 16" fill="none">
                <path
                  d="m3 8 3 3 7-7"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              {tm("alreadyOwned", { count: a.ownedCount! })}
            </span>
          )}
          <div
            className="yk-market-tile-line"
            data-large-price={a.amount >= 1_000_000 ? "" : undefined}
          >
            {labelId && a.endsAt ? (
              <LotClock
                end={a.endsAt}
                initial={a.remaining}
                labelId={labelId}
                label={label}
              />
            ) : (
              <span
                className={`yk-market-timer ${outcome ? "yk-market-ended-date" : a.finished ? "" : urgencyClass(a.remainingSeconds)}`}
              >
                <HourglassIcon />
                {outcome ? ended : a.finished ? tm("ended") : a.remaining}
              </span>
            )}
            {outcome !== "unsold" && (
              <Karas amount={a.amount} className="yk-market-price" />
            )}
          </div>
          {a.status && (
            <span className="yk-market-tile-state">
              <AuctionStatus status={a.status} />
            </span>
          )}
        </div>
      </Link>
    </li>
  );
}
const MemoAuctionTile = memo(AuctionTile);

const marketEmptyStates = marketEmptyStateKeys;
type MineTab = keyof typeof marketEmptyStates;
const mineTabs = [
  ["all", "All"],
  ["mine", "Active"],
  ["won", "Won"],
  ["sales", "Sold"],
  ["unsold", "Unsold"]
] as const;

export type MarketSort = "end" | "asc" | "desc" | "popular";
export function compareMarketAuctions(
  a: AuctionPresentation,
  b: AuctionPresentation,
  sort: MarketSort
) {
  // Personal watchlist comes first; keep the selected sort inside each group.
  const watchedFirst = Number(!!b.wishlist) - Number(!!a.wishlist);
  if (watchedFirst) return watchedFirst;
  // "end": live auctions first (ending soonest), then history by most recent end.
  const endTime = (x: AuctionPresentation) => Date.parse(x.endsAt ?? "") || 0;
  return sort === "asc"
    ? a.amount - b.amount
    : sort === "desc"
      ? b.amount - a.amount
      : sort === "popular"
        ? (b.popularity ?? 0) - (a.popularity ?? 0) ||
          a.remainingSeconds - b.remainingSeconds ||
          a.id.localeCompare(b.id)
        : Number(!!a.finished) - Number(!!b.finished) ||
          (a.finished
            ? endTime(b) - endTime(a)
            : a.remainingSeconds - b.remainingSeconds);
}
export function MarketView({
  initialSection = "browse",
  navigation,
  browseOnly = false,
  browseActions,
  bidFilter,
  browseEmpty,
  cardPreview,
  blackMarket,
  rarityOptions,
  pageHeading,
  lists,
  activeSales,
  marketPage,
  marketLimit = MARKET_PAGE_SIZE,
  initialNavigation,
  onRememberNavigation,
  loadingMore = false,
  onQueryChange,
  onLoadMore
}: {
  initialSection?: "browse" | "mine";
  navigation?: (section: "browse" | "mine", filters?: boolean) => ReactNode;
  browseOnly?: boolean;
  browseActions?: ReactNode;
  bidFilter?: { active: boolean; onChange: (active: boolean) => void };
  browseEmpty?: ReactNode;
  cardPreview?: {
    cards: readonly Card[];
    render: (matches: (card: Card) => boolean) => ReactNode;
  };
  blackMarket?: "auctions" | "results" | "upcoming";
  rarityOptions?: readonly Rarity[];
  pageHeading?: ReactNode;
  lists?: Record<"active" | "mine" | "won" | "sold", AuctionPresentation[]>;
  activeSales?: string;
  marketPage?: MarketPage;
  marketLimit?: number;
  initialNavigation?: MarketReturn | null;
  onRememberNavigation?: (navigation: MarketReturn) => void;
  loadingMore?: boolean;
  onQueryChange?: (query: MarketQuery) => void;
  onLoadMore?: () => void;
  onToggleWatch?: (id: string) => Promise<void>;
}) {
  const tm = useTranslations("market");
  const format = useFormatter();
  const formatKaras = (amount: number) => format.number(amount) + " Karas";

  const [section, setSection] = useState(
    initialNavigation?.section ?? initialSection
  );
  const [mineTab, setMineTab] = useState<MineTab>(
    initialNavigation?.mineTab ?? "all"
  );
  const [query, setQuery] = useState(initialNavigation?.query ?? "");
  const [rarity, setRarity] = useState<Rarity[]>(
    initialNavigation?.rarity ?? []
  );
  const [marketSort, setMarketSort] = useMarketSort();
  const tb = useTranslations("blackMarket");
  const [editionSort, setEditionSort] = useState<MarketSort>(
    initialNavigation?.sort === "end"
      ? "popular"
      : (initialNavigation?.sort ?? "popular")
  );
  const sort = blackMarket ? editionSort : marketSort;
  const setSort = blackMarket ? setEditionSort : setMarketSort;
  const defaultSort = blackMarket ? "popular" : "end";
  // A scheduled edition deliberately hides most variants until it opens.
  const showVariants = blackMarket === "auctions" || blackMarket === "results";
  const [variants, setVariants] = useState(initialNavigation?.variants ?? []);
  const [category, setCategory] = useState(initialNavigation?.category ?? "");
  const marketRoot = useRef<HTMLElement>(null);
  const scrollRestored = useRef(false);
  const navigationChanged = useRef(false);
  useLayoutEffect(() => {
    // Next's Activity cache keeps refs/state but restarts effects on re-entry.
    // Each return must be eligible for a fresh scroll restoration.
    scrollRestored.current = false;
    navigationChanged.current = false;
  }, []);
  const [filtersOpen, setFiltersOpen] = useState(false);
  useEffect(() => {
    if (!onQueryChange) return;
    const timer = window.setTimeout(
      () =>
        onQueryChange({
          query,
          rarity,
          category,
          sort: section === "browse" ? sort : "end",
          section: section === "browse" ? "active" : mineTab
        }),
      250
    );
    return () => window.clearTimeout(timer);
  }, [query, rarity, category, sort, section, mineTab, onQueryChange]);
  const matches = (a: { card: AuctionData["card"] }) =>
    (!showVariants ||
      variants.every(key =>
        key === "shiny" ? a.card.shiny : a.card.firstLrCopy
      )) &&
    matchesCardSearch(query, [a.card.name, a.card.anime]) &&
    (!rarity.length || rarity.includes(a.card.rarity)) &&
    (!category || a.card.category === category);
  const matchesCard = (card: Card) => matches({ card });
  // Seller history is one legacy list; split it by outcome for Sold and Unsold.
  const myLists: Record<MineTab, AuctionPresentation[]> | undefined = lists && {
    all: [...lists.mine, ...lists.won, ...lists.sold],
    mine: lists.mine,
    won: lists.won,
    sales: lists.sold.filter(a => a.status === "sold"),
    unsold: lists.sold.filter(a => a.status === "unsold")
  };
  const categories =
    marketPage?.categories ??
    [
      ...new Set(
        cardPreview?.cards.map(card => card.category) ??
          (section === "browse" ? lists?.active : myLists?.[mineTab])?.map(
            a => a.card.category
          )
      )
    ].sort();
  const filtered = !!(
    query ||
    rarity.length ||
    category ||
    (showVariants && variants.length)
  );
  const browse = lists?.active
    .filter(matches)
    .sort((a, b) => compareMarketAuctions(a, b, sort));
  const mine = myLists?.[mineTab]
    .filter(matches)
    .sort((a, b) => compareMarketAuctions(a, b, "end"));
  const counts = marketPage?.counts;
  const mineCounts: Partial<Record<MineTab, number>> | undefined = myLists && {
    all:
      counts?.all ??
      (counts ? counts.mine + counts.won + counts.sold : myLists.all.length),
    mine: counts?.mine ?? myLists.mine.length,
    won: counts?.won ?? myLists.won.length,
    // Before the history migration the server only counts seller history as a whole.
    sales: counts ? counts.sales : myLists.sales.length,
    unsold: counts ? counts.unsold : myLists.unsold.length
  };
  const mineCount = mineCounts?.all;
  const shown = section === "browse" ? browse : mine;
  const scrollReady = shown !== undefined || blackMarket === "results";
  useLayoutEffect(() => {
    if (
      !initialNavigation ||
      scrollRestored.current ||
      !scrollReady ||
      !marketRoot.current
    )
      return;
    if (navigationChanged.current) return;
    return restoreMarketScroll(initialNavigation, marketRoot.current, () => {
      scrollRestored.current = true;
    });
  }, [initialNavigation, scrollReady]);
  const heading = cardPreview
    ? tm("previewCardCount", {
        count: cardPreview.cards.filter(matchesCard).length
      })
    : !shown
      ? tm("loading")
      : section === "browse"
        ? tm("upForAuction", { count: shown.length })
        : tm(`count${mineTab}`, { count: shown.length });
  const recap =
    counts?.sales != null && counts.unsold != null
      ? tm(
          counts.salesKaras ? "recapSales" : "recap",
          counts.salesKaras
            ? {
                recap: tm("recap", {
                  won: format.number(counts.won),
                  sold: format.number(counts.sales),
                  unsold: format.number(counts.unsold)
                }),
                amount: formatKaras(counts.salesKaras)
              }
            : {
                won: format.number(counts.won),
                sold: format.number(counts.sales),
                unsold: format.number(counts.unsold)
              }
        )
      : undefined;
  const toolbar = (
    <div className="yk-collection-toolbar yk-market-toolbar-band">
      <button
        type="button"
        className="yk-mobile-filter-trigger"
        aria-expanded={filtersOpen}
        aria-controls="market-filters"
        onClick={() => setFiltersOpen(true)}
      >
        <svg
          aria-hidden="true"
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path d="M4 6h16M7 12h10M10 18h4" />
        </svg>
        {tm("filters")}
        {filtered || bidFilter?.active ? <span>•</span> : null}
      </button>
      {!cardPreview &&
        (browseOnly ? (
          <>
            <h2 className="yk-black-market-auctions-heading">
              {tm(labelKeys.Auctions)}
              {shown && (
                <span aria-hidden="true">{format.number(shown.length)}</span>
              )}
            </h2>
            {browseActions}
          </>
        ) : (
          <>
            {navigation?.(section) ?? (
              <div
                className="yk-market-sections"
                role="tablist"
                aria-label={tm("sections")}
              >
                {(
                  [
                    [
                      "browse",
                      "Auctions",
                      counts?.active ?? lists?.active.length
                    ],
                    ["mine", "My auctions", mineCount]
                  ] as const
                ).map(([key, label, count]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={section === key}
                    className="yk-market-section"
                    onClick={() => {
                      setSection(key);
                      setCategory("");
                    }}
                  >
                    {tm(labelKeys[label])}
                    {count != null && <span>{count}</span>}
                  </button>
                ))}
              </div>
            )}
            <div className="yk-market-band-actions">
              <StatusPill>
                {tm("activeListings", { count: activeSales ?? "—" })}
              </StatusPill>
            </div>
          </>
        ))}
    </div>
  );
  return (
    <section
      ref={marketRoot}
      aria-label={tm("region")}
      className="yk-market"
      data-card-preview={!!cardPreview || undefined}
      onChangeCapture={() => {
        navigationChanged.current = true;
      }}
      onClickCapture={event => {
        if (
          initialNavigation === undefined ||
          event.button !== 0 ||
          event.ctrlKey ||
          event.metaKey ||
          event.shiftKey ||
          event.altKey
        )
          return;
        const link = (event.target as HTMLElement).closest<HTMLAnchorElement>(
          'a[href^="/market/"]'
        );
        const tile = link?.closest<HTMLElement>("[data-market-auction]");
        if (!tile || link?.target === "_blank") return;
        const navigation: MarketReturn = {
          section,
          mineTab,
          query,
          rarity,
          category,
          sort,
          ...(showVariants ? { variants } : {}),
          limit: marketLimit,
          scrollY: window.scrollY,
          anchorId: tile.dataset.marketAuction!,
          anchorTop: tile.getBoundingClientRect().top,
          savedAt: Date.now()
        };
        if (onRememberNavigation) onRememberNavigation(navigation);
        else rememberMarketReturn(navigation);
      }}
    >
      {pageHeading || browseOnly ? (
        <header className="yk-market-heading">
          {pageHeading}
          <p role="status" className="sr-only">
            {heading}
          </p>
          {toolbar}
        </header>
      ) : (
        <div className="yk-catalogue-heading">
          <div>
            <p role="status" className="font-display text-xl">
              {heading}
            </p>
            <p className="mt-1 text-xs text-ink-3">
              {filtered
                ? tm("matching")
                : section === "browse"
                  ? tm("allActive")
                  : tm("yourListings")}
            </p>
          </div>
        </div>
      )}
      <div className="yk-collection-layout">
        <MarketFilterPanel
          id="market-filters"
          open={filtersOpen}
          onClose={() => setFiltersOpen(false)}
          query={query}
          setQuery={setQuery}
          resetDisabled={
            !(
              filtered ||
              bidFilter?.active ||
              (!cardPreview &&
                (section === "browse"
                  ? sort !== defaultSort
                  : mineTab !== "all"))
            )
          }
          onReset={() => {
            setQuery("");
            setRarity([]);
            setVariants([]);
            bidFilter?.onChange(false);
            setCategory("");
            setSort(defaultSort);
            setMineTab("all");
          }}
          rarity={rarity}
          rarityOptions={rarityOptions}
          toggleRarity={r =>
            setRarity(current => toggleFilterValue(current, r))
          }
          categories={categories}
          category={category}
          setCategory={setCategory}
          personal={
            bidFilter ? (
              <button
                type="button"
                className="yk-filter-option"
                aria-pressed={bidFilter.active}
                onClick={() => bidFilter.onChange(!bidFilter.active)}
              >
                <span className="yk-filter-check" />
                <span>{tb("myBids")}</span>
              </button>
            ) : !cardPreview ? (
              navigation?.(section, true)
            ) : undefined
          }
          sort={sort}
          sortOptions={
            section === "browse" && !cardPreview
              ? blackMarket === "auctions"
                ? ["asc", "desc", "popular"]
                : ["end", "asc", "desc", "popular"]
              : undefined
          }
          setSort={setSort}
        >
          {showVariants && (
            <FilterGroup title={tb("variants")}>
              {(["shiny", "firstCopy"] as const).map(key => (
                <button
                  key={key}
                  type="button"
                  className="yk-filter-option"
                  aria-pressed={variants.includes(key)}
                  onClick={() =>
                    setVariants(current => toggleFilterValue(current, key))
                  }
                >
                  <span className="yk-filter-check" />
                  <span>{tb(key)}</span>
                </button>
              ))}
            </FilterGroup>
          )}
          {section === "mine" && (
            <CatalogueFilterSection title="Status">
              {mineTabs.map(([key, label]) => (
                <button
                  type="button"
                  key={key}
                  className="yk-filter-option"
                  aria-pressed={mineTab === key}
                  onClick={() => setMineTab(key)}
                >
                  <span className="yk-filter-check" />
                  <span>{tm(labelKeys[label])}</span>
                  {mineCounts?.[key] != null && (
                    <strong>{format.number(mineCounts[key])}</strong>
                  )}
                </button>
              ))}
            </CatalogueFilterSection>
          )}
        </MarketFilterPanel>
        <div className="yk-collection-main">
          {!pageHeading && !browseOnly && toolbar}
          {cardPreview ? (
            cardPreview.render(matchesCard)
          ) : section === "browse" ? (
            !browse ? (
              <Unavailable>{tm("loading")}</Unavailable>
            ) : !browse.length ? (
              <Unavailable>
                {filtered ? tm("noMatch") : (browseEmpty ?? tm("noActive"))}
              </Unavailable>
            ) : (
              <ul
                className="yk-card-grid yk-market-list"
                aria-label={tm("activeLabel")}
              >
                {browse.map(a => (
                  <MemoAuctionTile key={a.id} auction={a} />
                ))}
              </ul>
            )
          ) : !lists || !mine ? (
            <Unavailable>{tm("loadingMine")}</Unavailable>
          ) : (
              mineCounts?.[mineTab] != null
                ? !mineCounts[mineTab]
                : !mine.length && !filtered
            ) ? (
            <div role="status" className="yk-empty-state">
              <span
                aria-hidden="true"
                className="font-display text-3xl text-accent-gold"
              >
                ✦
              </span>
              <p className="mt-4 font-display text-lg">
                {tm(marketEmptyStates[mineTab].title)}
              </p>
              <p className="mt-2 max-w-md text-sm leading-6 text-ink-2">
                {tm(marketEmptyStates[mineTab].text)}
              </p>
              {mineTab === "sales" || mineTab === "unsold" ? (
                <Link
                  href="/collection"
                  className="yk-button yk-button-secondary mt-6"
                >
                  {tm(marketEmptyStates[mineTab].action)}
                </Link>
              ) : (
                <Button
                  variant="secondary"
                  className="mt-6"
                  onClick={() => {
                    setSection("browse");
                    setSort("end");
                  }}
                >
                  {tm(marketEmptyStates[mineTab].action)}
                </Button>
              )}
            </div>
          ) : !mine.length ? (
            <Unavailable>{tm("noMatch")}</Unavailable>
          ) : (
            <>
              {recap && <p className="yk-market-recap">{recap}</p>}
              <ul
                className="yk-card-grid yk-market-list"
                aria-label={tm("mineLabel", {
                  status: tm(
                    "label" + mineTab[0].toUpperCase() + mineTab.slice(1)
                  )
                })}
              >
                {mine.map(a => (
                  <MemoAuctionTile key={a.id} auction={a} />
                ))}
              </ul>
            </>
          )}
          {lists &&
          !cardPreview &&
          (shown?.length || (onLoadMore && marketPage?.hasMore)) ? (
            <BrowseFooter summary={heading}>
              <div className="yk-market-footer-actions">
                {onLoadMore &&
                  marketPage?.hasMore &&
                  marketLimit < MARKET_MAX_ITEMS && (
                    <Button
                      variant="secondary"
                      disabled={loadingMore}
                      onClick={onLoadMore}
                    >
                      {loadingMore ? tm("loadingMore") : tm("loadMore")}
                    </Button>
                  )}
                <p role="status" className="text-sm text-ink-2">
                  {loadingMore ? (
                    tm("loading")
                  ) : marketPage?.hasMore && marketLimit >= MARKET_MAX_ITEMS ? (
                    tm("limit")
                  ) : marketPage && !marketPage.hasMore ? (
                    <span className="sr-only">{tm("allLoaded")}</span>
                  ) : (
                    ""
                  )}
                </p>
              </div>
            </BrowseFooter>
          ) : null}
        </div>
      </div>
    </section>
  );
}
export type AuctionChatAdapter = {
  get: typeof getAuctionChat;
  send: typeof sendAuctionChatMessage;
  moderation?: ModerationAdapter;
  preview?: PlayerPreviewAdapter;
};
const liveAuctionChat: AuctionChatAdapter = {
  get: getAuctionChat,
  send: sendAuctionChatMessage
};
// Mirrors the server-wide minimum spacing between two chat messages.
const AUCTION_CHAT_SUCCESS_COOLDOWN_SECONDS = 3;
function auctionChatCooldownUntil(
  currentUntil: number,
  delaySeconds: number,
  currentTime = Date.now()
) {
  return Math.max(currentUntil, currentTime + delaySeconds * 1000);
}
/* eslint-disable @next/next/no-img-element -- The auction chat plays the original Giphy GIFs. */
export function AuctionChatPanel({
  auctionId,
  refreshKey,
  finished,
  adapter = liveAuctionChat,
  presentation
}: {
  auctionId: string;
  refreshKey: number;
  finished: boolean;
  adapter?: AuctionChatAdapter;
  presentation?: {
    id: string;
    title: string;
    hint: string;
    locked: string;
    lockedAction?: ReactNode;
    closed: string;
    reportContext: ReportInput["contextType"];
  };
}) {
  const t = useTranslations();
  const format = useFormatter();
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [reportMessage, setReportMessage] = useState("");
  const [chat, setChat] =
    useState<Awaited<ReturnType<typeof getAuctionChat>>>();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sendError, setSendError] = useState("");
  const [retryUntil, setRetryUntil] = useState(0);
  const [retrySeconds, setRetrySeconds] = useState(0);
  const retryUntilRef = useRef(0);
  const sendLockRef = useRef(false);
  const listRef = useRef<HTMLOListElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const mentionIndexRef = useRef(0);
  const mentionMatch = draft.match(/(?:^|\s)@([^\s@]*)$/);
  const mentionQuery = mentionMatch?.[1].toLocaleLowerCase("en-US");
  const hasMention = !!mentionMatch;
  const mentionOptions = useMemo(
    () =>
      hasMention
        ? (chat?.participants
            .filter(
              participant =>
                !participant.mine &&
                participant.pseudo
                  .toLocaleLowerCase("en-US")
                  .startsWith(mentionQuery ?? "")
            )
            .slice(0, 5) ?? [])
        : [],
    [chat?.participants, hasMention, mentionQuery]
  );
  const [mentionSelection, setMentionSelection] = useState<{
    options: typeof mentionOptions;
    index: number;
  }>();
  const mentionPlayers = [
    ...(chat?.participants ?? []),
    ...(chat?.messages ?? [])
  ];
  const mentionIndex =
    mentionSelection?.options === mentionOptions ? mentionSelection.index : 0;
  const chatRead = useRef(0);
  const readingChat = useRef(false);
  const load = useMemo(
    () => async () => {
      if (readingChat.current || document.hidden) return;
      const read = ++chatRead.current;
      readingChat.current = true;
      try {
        const value = await adapter.get(auctionId);
        if (read !== chatRead.current) return;
        setChat(value);
        setError("");
      } catch (e) {
        if (read === chatRead.current)
          setError(e instanceof Error ? e.message : "Chat unavailable.");
      } finally {
        if (read === chatRead.current) readingChat.current = false;
      }
    },
    [auctionId, adapter]
  );
  useEffect(
    () => () => {
      ++chatRead.current;
      readingChat.current = false;
    },
    [load]
  );
  useEffect(() => {
    const refresh = () => void load();
    const frame = window.requestAnimationFrame(refresh);
    const timer = window.setInterval(refresh, finished ? 30000 : 3000);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearInterval(timer);
    };
  }, [load, finished, refreshKey]);
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [chat?.messages.length]);
  useEffect(() => {
    const textarea = document.getElementById("auction-chat-message");
    if (
      !(textarea instanceof HTMLTextAreaElement) ||
      mentionOptions.length === 0
    )
      return;
    mentionIndexRef.current = 0;
    const navigate = (event: KeyboardEvent) => {
      if (event.isComposing || mentionIndexRef.current < 0) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        mentionIndexRef.current = -1;
        setMentionSelection({ options: mentionOptions, index: -1 });
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        mentionIndexRef.current =
          (mentionIndexRef.current +
            (event.key === "ArrowDown" ? 1 : -1) +
            mentionOptions.length) %
          mentionOptions.length;
        setMentionSelection({
          options: mentionOptions,
          index: mentionIndexRef.current
        });
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        event.stopPropagation();
        selectMention(mentionOptions[mentionIndexRef.current].pseudo);
      }
    };
    textarea.addEventListener("keydown", navigate);
    return () => textarea.removeEventListener("keydown", navigate);
  }, [mentionOptions]);
  useEffect(() => {
    if (!retryUntil) return;
    const timer = window.setInterval(() => {
      const secondsLeft = Math.max(
        0,
        Math.ceil((retryUntilRef.current - Date.now()) / 1000)
      );
      setRetrySeconds(secondsLeft);
      if (!secondsLeft) {
        retryUntilRef.current = 0;
        setRetryUntil(0);
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [retryUntil]);
  function waitToSend(seconds: number) {
    const nextUntil = auctionChatCooldownUntil(retryUntilRef.current, seconds);
    if (nextUntil === retryUntilRef.current) return;
    retryUntilRef.current = nextUntil;
    setRetryUntil(nextUntil);
    setRetrySeconds(Math.ceil((nextUntil - Date.now()) / 1000));
  }
  function insertEmoji(id: string) {
    const emoji = reactionEmoji(id)?.emoji;
    const input = composerRef.current;
    if (!emoji || !input || busy || retryUntilRef.current > Date.now()) return;
    const next = insertMessageEmoji(
      draft,
      emoji,
      input.selectionStart,
      input.selectionEnd,
      500
    );
    if (!next) return;
    setDraft(next.text);
    window.requestAnimationFrame(() => {
      if (!input.isConnected || input.disabled) return;
      input.focus({ preventScroll: true });
      input.setSelectionRange(next.caret, next.caret);
    });
  }
  async function send(gif?: GifChoice) {
    const message = draft.trim();
    if (
      (!message && !gif) ||
      busy ||
      sendLockRef.current ||
      retryUntilRef.current > Date.now()
    )
      return;
    sendLockRef.current = true;
    setBusy(true);
    setSendError("");
    try {
      const sent = await adapter.send(auctionId, message, gif?.url);
      ++chatRead.current;
      readingChat.current = false;
      setChat(current =>
        current
          ? {
              ...current,
              messages: current.messages.some(item => item.id === sent.id)
                ? current.messages
                : [...current.messages, sent]
            }
          : current
      );
      if (!gif) setDraft("");
      waitToSend(AUCTION_CHAT_SUCCESS_COOLDOWN_SECONDS);
    } catch (e) {
      if (
        e instanceof Error &&
        "retryAfterSeconds" in e &&
        typeof e.retryAfterSeconds === "number"
      ) {
        waitToSend(e.retryAfterSeconds);
      } else {
        setSendError(
          e instanceof Error ? e.message : "Couldn't send this message."
        );
      }
    } finally {
      sendLockRef.current = false;
      setBusy(false);
    }
  }
  function selectMention(pseudo: string) {
    setDraft(current => current.replace(/@([^\s@]*)$/, `@${pseudo} `));
  }
  return (
    <section
      id={presentation?.id ?? "chat-enchere"}
      className="yk-auction-chat"
      aria-label={presentation?.title ?? t("profileUi.auctionChat")}
    >
      <div className="yk-auction-chat-head">
        <div>
          <h2 className="yk-section-title">
            {presentation?.title ?? t("profileUi.auctionChat")}
          </h2>
          <p>
            {presentation?.hint ?? t("profileUi.auctionChatParticipantsHint")}
          </p>
        </div>
        <span>
          {t("profileUi.chatMessageCount", {
            count: chat?.messages.length ?? 0
          })}
        </span>
      </div>
      {!chat && !error ? (
        <p className="yk-auction-chat-empty">{t("profileUi.loadingChat")}</p>
      ) : chat?.messages.length ? (
        <ol ref={listRef} className="yk-auction-chat-list" aria-live="polite">
          {chat.messages.map(item => (
            <li key={item.id} className={item.mine ? "is-mine" : undefined}>
              <StyledPlayerAvatar
                name={item.pseudo}
                image={item.avatarUrl ?? undefined}
                size={30}
                cosmetics={item.profileStyle}
              />
              <div>
                <p>
                  <Link href={`/profile/${encodeURIComponent(item.pseudo)}`}>
                    <StyledPlayerName
                      name={item.pseudo}
                      playerId={item.userId}
                      cosmetics={item.profileStyle}
                      fallbackLabel={
                        item.mine && !presentation
                          ? t("profileUi.you")
                          : undefined
                      }
                    />
                    <small
                      className="yk-auction-player-title"
                      data-default-title={
                        !item.profileStyle?.titleId ||
                        item.profileStyle.titleId === "collector"
                      }
                    >
                      <PlayerTitle titleId={item.profileStyle?.titleId} />
                    </small>
                  </Link>
                  <time dateTime={item.createdAt}>
                    {format.dateTime(new Date(item.createdAt), {
                      timeZone,
                      hour: "2-digit",
                      minute: "2-digit"
                    })}
                  </time>
                </p>
                {item.gifUrl ? (
                  <img
                    className="yk-auction-chat-gif"
                    src={item.gifUrl}
                    alt={t("profileUi.sharedGIF")}
                    loading="lazy"
                    decoding="async"
                  />
                ) : (
                  <AuctionMessageText
                    message={item.message}
                    players={mentionPlayers}
                    adapter={adapter.preview}
                  />
                )}
                {!item.mine && (
                  <PlayerModeration
                    userId={item.userId}
                    pseudo={item.pseudo}
                    contextId={item.id}
                    contextType={presentation?.reportContext}
                    className="yk-auction-chat-moderation"
                    adapter={adapter.moderation}
                    onReported={() =>
                      setReportMessage(
                        "Thanks, your report has been submitted."
                      )
                    }
                    onBlocked={() => void load()}
                  />
                )}
              </div>
            </li>
          ))}
        </ol>
      ) : chat ? (
        <p className="yk-auction-chat-empty">{t("profileUi.noMessagesYet")}</p>
      ) : null}
      {reportMessage && (
        <p role="status" className="text-sm text-ink-2">
          {t(gameErrorKey(reportMessage, "profileUi.profileUnavailable"))}
        </p>
      )}
      {error && (
        <p role="alert" className="yk-auction-alert">
          {t(gameErrorKey(error, "profileUi.profileUnavailable"))}
        </p>
      )}
      {sendError && (
        <p role="alert" className="yk-auction-alert">
          {t(gameErrorKey(sendError, "profileUi.profileUnavailable"))}
        </p>
      )}
      {chat?.canPost && !finished ? (
        <form
          className="yk-auction-chat-form"
          onSubmit={event => {
            event.preventDefault();
            void send();
          }}
        >
          <label className="sr-only" htmlFor="auction-chat-message">
            {t("profileUi.yourMessage")}
          </label>
          <div className="yk-auction-chat-composer">
            <textarea
              id="auction-chat-message"
              ref={composerRef}
              maxLength={500}
              rows={2}
              value={draft}
              disabled={busy}
              aria-autocomplete="list"
              aria-controls="auction-mention-options"
              onChange={event => setDraft(event.target.value)}
              onKeyDown={event => {
                if (
                  event.key === "Enter" &&
                  !event.shiftKey &&
                  !event.nativeEvent.isComposing
                ) {
                  event.preventDefault();
                  void send();
                }
              }}
              placeholder={t("profileUi.auctionChatPlaceholder")}
            />
            {mentionOptions.length > 0 && mentionIndex >= 0 && (
              <ul
                id="auction-mention-options"
                className="yk-auction-mention-options"
                role="listbox"
                aria-label={t("profileUi.participantsYouCanMention")}
              >
                {mentionOptions.map((participant, index) => (
                  <li key={participant.userId}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={index === mentionIndex}
                      onMouseDown={event => event.preventDefault()}
                      onClick={() => selectMention(participant.pseudo)}
                    >
                      <StyledPlayerAvatar
                        name={participant.pseudo}
                        image={participant.avatarUrl ?? undefined}
                        size={26}
                        cosmetics={participant.profileStyle}
                      />
                      <span>
                        @
                        <StyledPlayerName
                          name={participant.pseudo}
                          playerId={participant.userId}
                          cosmetics={participant.profileStyle}
                        />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="yk-auction-chat-toolbar">
            <div className="yk-auction-chat-tools">
              <GifPicker
                disabled={busy || retrySeconds > 0}
                onSelect={gif => void send(gif)}
              />
              <EmojiReactionPicker
                mode="message"
                disabled={busy || retrySeconds > 0}
                selected={[]}
                onSelect={insertEmoji}
              />
            </div>
            <span>
              {t("profileUi.chatComposerHint", { count: draft.length })}
            </span>
            <Button
              type="submit"
              className="yk-auction-chat-send"
              disabled={busy || retrySeconds > 0 || !draft.trim()}
              aria-label={
                retrySeconds > 0
                  ? t("profileUi.auctionSendCooldown")
                  : undefined
              }
            >
              {busy
                ? t("market.sending")
                : retrySeconds > 0
                  ? `${retrySeconds} s`
                  : t("profileUi.send")}
            </Button>
          </div>
        </form>
      ) : (
        <>
          <p className="yk-auction-chat-locked">
            {finished
              ? (presentation?.closed ?? t("profileUi.auctionChatClosed"))
              : (presentation?.locked ?? t("profileUi.placeABidToJoinTheChat"))}
          </p>
          {!finished && presentation?.lockedAction}
        </>
      )}
    </section>
  );
}
/* eslint-enable @next/next/no-img-element */
export function AuctionView({
  auction,
  onBid,
  onCancel,
  onToggleWatch,
  chatAdapter
}: {
  auction?: AuctionPresentation;
  onBid?: (amount: number) => Promise<void>;
  onCancel?: () => Promise<void>;
  onToggleWatch?: () => Promise<void>;
  chatAdapter?: AuctionChatAdapter;
}) {
  const t = useTranslations();
  const format = useFormatter();
  const formatKaras = (amount: number) => format.number(amount) + " Karas";
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const [offer, setOffer] = useState("");
  const [pending, setPending] = useState(false);
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [error, setError] = useState("");
  async function bid(amount: number) {
    if (!onBid || pending) return;
    setPending(true);
    setError("");
    try {
      await onBid(amount);
      setOffer("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't place this bid.");
    } finally {
      setPending(false);
    }
  }
  async function cancel() {
    if (!onCancel || pending) return;
    setPending(true);
    setError("");
    try {
      await onCancel();
      setCancelConfirm(false);
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Couldn't cancel this listing."
      );
      setCancelConfirm(false);
    } finally {
      setPending(false);
    }
  }
  if (!auction)
    return (
      <Unavailable>{t("profileUi.auctionCurrentlyUnavailable")}</Unavailable>
    );
  // Display-only comparisons of values already provided by the adapter; the RPC stays the source of truth.
  const offerValue = offer.trim() === "" ? undefined : Number(offer);
  const offerTooLow =
    offerValue != null &&
    auction.minimumBid != null &&
    (!Number.isFinite(offerValue) || offerValue < auction.minimumBid);
  const quickShort =
    auction.balance != null &&
    auction.nextBid != null &&
    auction.balance < auction.nextBid;
  const offerShort =
    offerValue != null &&
    auction.balance != null &&
    offerValue > auction.balance;
  const biddable = !!onBid && !auction.finished && auction.nextBid != null;
  const franchise = auction.card.anime?.trim();
  const includedCosmetics = Object.values(auction.card.cosmetics ?? {}).flatMap(
    id => {
      const nameKey = `cosmeticShop.items.${cosmeticNameId(id)}`;
      if (!t.has(nameKey)) return [];
      const finish = cardCosmeticFinish(id);
      const name = t(nameKey);
      return [
        {
          id,
          name: finish
            ? t("cosmeticShop.cosmeticWithColor", {
                name,
                color: t(`cosmeticShop.colors.${finish.color}`)
              })
            : name
        }
      ];
    }
  );
  return (
    <div
      className={`yk-auction-page${auction.isMystery ? " yk-mystery-detail" : ""}`}
    >
      {auction.isMystery ? (
        <MysteryAuctionStage
          auctionId={auction.id}
          card={auction.card}
          hidden={auction.mysteryHidden}
          chance={auction.mysteryLrChance}
          misses={auction.mysteryMisses}
          finished={auction.finished}
        />
      ) : (
        <div className="yk-auction-art">
          <YokaiCard {...auction.card} />
        </div>
      )}
      <div className="yk-auction-main">
        <header className="yk-auction-header">
          {(!auction.isMystery || !auction.mysteryHidden) && (
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`text-sm font-bold tracking-widest ${catalogueRarityText[auction.card.rarity]}`}
                >
                  {auction.card.rarity}
                </span>
                {auction.status && <AuctionStatus status={auction.status} />}
              </div>
              <h2 className="mt-2 font-display">{auction.card.name}</h2>
              {includedCosmetics.length > 0 && (
                <div className="mt-2 text-sm text-ink-2">
                  <p className="font-semibold">
                    {t("cosmeticShop.auctionEffectsIncluded")}
                  </p>
                  <ul className="mt-1 flex flex-wrap gap-2">
                    {includedCosmetics.map(({ id, name }) => (
                      <li
                        key={id}
                        className="rounded-full border border-veil px-2 py-1"
                      >
                        {name}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {!auction.isMystery && (
                <p className="yk-auction-seller mt-2 flex-wrap text-sm text-ink-2">
                  {franchise && (
                    <>
                      <Link
                        href={`/catalog?q=${encodeURIComponent(franchise)}`}
                        className="min-w-0 break-words underline underline-offset-4 hover:text-accent-gold"
                      >
                        <CardFranchise card={auction.card} className="" />
                      </Link>
                      <span aria-hidden="true">·</span>
                    </>
                  )}
                  {t("profileUi.listedBy")}{" "}
                  {auction.isBlackMarket ? (
                    <Avatar name={t("blackMarket.seller")} size={26} />
                  ) : (
                    <Avatar
                      name={auction.seller}
                      image={auction.sellerAvatarUrl ?? undefined}
                      size={26}
                    />
                  )}
                  {auction.isBlackMarket ? (
                    <span className="font-semibold">
                      {t("blackMarket.seller")}
                    </span>
                  ) : auction.sellerId === null ? (
                    <span className="font-semibold">
                      {t("profileUi.deletedPlayer")}
                    </span>
                  ) : (
                    <Link
                      href={`/profile/${encodeURIComponent(auction.seller)}`}
                      className="font-semibold hover:text-accent-gold"
                    >
                      {auction.seller}
                    </Link>
                  )}
                  {!auction.isBlackMarket &&
                    auction.sellerId &&
                    auction.sellerProMonths != null && (
                      <MemberStar
                        name={auction.seller}
                        badgeMonth={auction.sellerProBadgeMonth}
                        badgeOverride={auction.sellerProBadgeOverride === true}
                        streak={auction.sellerProStreak ?? 0}
                        age={auction.sellerProMonths}
                      />
                    )}
                </p>
              )}
            </div>
          )}
          {onToggleWatch && !auction.isMystery && (
            <WatchButton
              watched={auction.wishlist}
              onToggle={onToggleWatch}
              className="yk-auction-watch"
            />
          )}
        </header>
        <section
          className="yk-auction-panel"
          aria-label={t("profileUi.placeABid")}
        >
          <div className="yk-auction-figures">
            <div>
              <p className="yk-auction-label">{t("profileUi.currentPrice")}</p>
              <Karas
                amount={auction.amount}
                className="yk-auction-price yk-karas-gold"
              />
              {!auction.isMystery && !auction.isBlackMarket && (
                <p className="mt-1 text-xs text-ink-3">
                  {t("profileUi.bidCount", { count: auction.bids })}
                </p>
              )}
            </div>
            <div>
              <p className="yk-auction-label">
                {auction.finished
                  ? t("profileUi.auctionEnded")
                  : t("profileUi.timeRemaining")}
              </p>
              <p
                className={`yk-auction-countdown font-display ${auction.finished ? "" : urgencyClass(auction.remainingSeconds)} ${auction.extended ? "yk-countdown-extended" : ""}`}
                aria-live="off"
              >
                {auction.finished ? "00:00:00" : auction.remaining}
              </p>
            </div>
          </div>
          {auction.isMystery && (
            <MysteryAuctionLeader winner={auction.winner} />
          )}
          {auction.extended && !auction.finished && (
            <p
              key={auction.endsAt}
              role="status"
              className="yk-auction-extension"
            >
              <HourglassIcon />
              {auction.isBlackMarket
                ? t("blackMarket.extended", {
                    count: auction.extensionMinutes ?? 1
                  })
                : t("profileUi.auctionExtended")}
            </p>
          )}
          {auction.isBlackMarket && !auction.finished && (
            <div className="yk-black-market-steps">
              {auction.nextLateIncrement && (
                <strong>
                  {auction.remainingSeconds <= 180 && auction.bidIncrement
                    ? t("blackMarket.lateSteps", {
                        current: auction.bidIncrement,
                        next: auction.nextLateIncrement
                      })
                    : t("blackMarket.nextLateStep", {
                        amount: auction.nextLateIncrement
                      })}
                </strong>
              )}
              <p>{t("blackMarket.extensionRule")}</p>
            </div>
          )}
          {!auction.extended &&
            auction.antiSnipeMessage &&
            !auction.finished && (
              <p className="yk-auction-hint">
                <HourglassIcon />
                {t("profileUi.antiSnipeMessage")}
              </p>
            )}
          {auction.finished ? (
            auction.mysteryHidden ? (
              <p role="status" className="yk-auction-hint">
                {t("mysteryAuction.revealing")}
              </p>
            ) : !auction.isMystery ? (
              <AuctionOutcome auction={auction} />
            ) : null
          ) : auction.isBlackMarket && auction.status === "leading" ? (
            <p role="status" className="yk-auction-hint">
              {t("blackMarket.leadingNotice")}
            </p>
          ) : auction.nextBid == null ? (
            <>
              <p className="yk-auction-hint">
                {t("profileUi.ownListingBidNotice")}
              </p>
              {onCancel &&
                (auction.bids === 0 ? (
                  <Button
                    variant="danger"
                    disabled={pending}
                    onClick={() => setCancelConfirm(true)}
                  >
                    {t("profileUi.cancelListing")}
                  </Button>
                ) : (
                  <p className="yk-auction-alert">
                    {t("profileUi.listingCancellationBlocked")}
                  </p>
                ))}
            </>
          ) : (
            <CommerceGate>
              <Button
                className="yk-bid-quick yk-karas-gold"
                disabled={!biddable || pending || quickShort}
                aria-busy={pending || undefined}
                onClick={() => void bid(auction.nextBid!)}
              >
                {auction.isBlackMarket
                  ? auction.bidIncrement
                    ? t("blackMarket.raiseBid", {
                        amount: auction.bidIncrement
                      })
                    : t("profileUi.placeBid")
                  : "+10 Karas"}
                <span>· {formatKaras(auction.nextBid)}</span>
              </Button>
              <form
                className="yk-auction-offer"
                onSubmit={event => {
                  event.preventDefault();
                  if (offerValue != null && !offerTooLow && !offerShort)
                    void bid(offerValue);
                }}
              >
                <label htmlFor="bid" className="yk-auction-label">
                  {t("profileUi.orEnterAnAmount")}
                </label>
                <div className="yk-auction-offer-row">
                  <input
                    id="bid"
                    type="number"
                    inputMode="numeric"
                    min={auction.minimumBid}
                    value={offer}
                    disabled={!biddable || pending}
                    onChange={e => setOffer(e.target.value)}
                    placeholder={
                      auction.minimumBid == null
                        ? t("profileUi.yourBid")
                        : t("profileUi.minimumBid", {
                            amount: auction.minimumBid
                          })
                    }
                    aria-invalid={offerTooLow || offerShort || undefined}
                    aria-describedby="bid-help"
                    className="auth-input min-w-0"
                  />
                  <Button
                    type="submit"
                    variant="secondary"
                    disabled={
                      !biddable ||
                      pending ||
                      offerValue == null ||
                      offerTooLow ||
                      offerShort
                    }
                  >
                    {t("profileUi.placeBid")}
                  </Button>
                </div>
                <p
                  id="bid-help"
                  className={`mt-2 text-xs ${offerTooLow ? "text-danger-ink" : "text-ink-3"}`}
                >
                  {offerTooLow && auction.minimumBid != null
                    ? t("profileUi.bidAtLeast", {
                        amount: formatKaras(auction.minimumBid)
                      })
                    : auction.isBlackMarket && auction.minimumBid != null
                      ? t("blackMarket.minimumBid", {
                          amount: auction.minimumBid
                        })
                      : t("profileUi.bidMinimumHint", {
                          amount:
                            auction.minimumBid != null
                              ? formatKaras(auction.minimumBid)
                              : "—"
                        })}
                </p>
              </form>
              <div className="yk-auction-balance">
                <span>{t("profileUi.yourBalance")}</span>
                <Karas amount={auction.balance} className="yk-karas-gold" />
              </div>
              {(quickShort || offerShort) && (
                <p role="alert" className="yk-auction-alert">
                  {t("profileUi.insufficientBalance", {
                    amount:
                      auction.balance != null
                        ? formatKaras(auction.balance)
                        : "—"
                  })}
                </p>
              )}
              <p className="text-xs text-ink-3">
                {t("profileUi.bidKarasNotice")}
              </p>
            </CommerceGate>
          )}
          {auction.bidSyncing && (
            <p role="status" className="yk-auction-hint">
              {t("blackMarket.bidSyncing")}
            </p>
          )}
          {error && (
            <p role="alert" className="yk-auction-alert">
              {error === "BLACK_MARKET_BID_TOO_LOW"
                ? t("blackMarket.bidChanged") +
                  (auction.nextBid != null
                    ? " " +
                      t("blackMarket.minimumBid", { amount: auction.nextBid })
                    : "")
                : error === "BLACK_MARKET_ALREADY_LEADING"
                  ? t("blackMarket.leadingNotice")
                  : error === "BLACK_MARKET_NOT_OPEN"
                    ? t("blackMarket.auctionClosed")
                    : t(gameErrorKey(error))}
            </p>
          )}
        </section>
        {!auction.isMystery && (
          <AuctionChatPanel
            auctionId={auction.id}
            refreshKey={auction.bids}
            finished={!!auction.finished}
            adapter={chatAdapter}
          />
        )}
      </div>
      {auction.isMystery && (
        <div className="yk-mystery-chat">
          <AuctionChatPanel
            auctionId={auction.id}
            refreshKey={auction.bids}
            finished={!!auction.finished}
            adapter={chatAdapter}
          />
        </div>
      )}
      <Modal
        open={cancelConfirm}
        onClose={() => {
          if (!pending) setCancelConfirm(false);
        }}
        title={t("profileUi.cancelListing")}
      >
        <p className="text-sm leading-6 text-ink-2">
          {t("profileUi.cancelListingNotice")}
        </p>
        <div className="mt-6 flex justify-end gap-3">
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() => setCancelConfirm(false)}
          >
            {t("profileUi.keepListing")}
          </Button>
          <Button
            variant="danger"
            disabled={pending}
            onClick={() => void cancel()}
          >
            {pending
              ? t("profileUi.canceling")
              : t("profileUi.confirmCancellation")}
          </Button>
        </div>
      </Modal>
      <section
        className="yk-auction-history"
        aria-label={t("profileUi.bidHistory")}
      >
        <h2 className="yk-section-title">
          {t("profileUi.bidHistory")}{" "}
          {auction.history?.length ? ` (${auction.history.length})` : ""}
        </h2>
        {auction.history?.length ? (
          <ol
            className="yk-auction-history-list mt-4"
            tabIndex={0}
            aria-label={t("profileUi.bidHistory")}
          >
            {auction.history.map((h, i) => (
              <li
                key={h.id}
                className={i === 0 ? "yk-history-leading" : undefined}
              >
                <Avatar
                  name={h.name}
                  image={h.avatarUrl ?? undefined}
                  size={28}
                />
                <div className="yk-bid-info min-w-0 flex-1 text-sm">
                  <div className="yk-bid-header">
                    <div className="yk-bid-player">
                      {h.mine ? (
                        <strong>{t("profileUi.you")}</strong>
                      ) : !h.name ||
                        h.name === "Joueur supprimé" ||
                        h.name === "Deleted player" ? (
                        <strong>{t("profileUi.deletedPlayer")}</strong>
                      ) : (
                        <Link
                          href={`/profile/${encodeURIComponent(h.name)}`}
                          className="font-semibold hover:text-accent-gold"
                        >
                          {h.name}
                        </Link>
                      )}
                      {h.proMonths != null && (
                        <MemberStar
                          name={h.name}
                          badgeMonth={h.proBadgeMonth}
                          badgeOverride={h.proBadgeOverride === true}
                          streak={h.proStreak ?? 0}
                          age={h.proMonths}
                        />
                      )}
                    </div>
                    {i === 0 && (
                      <StatusPill tone="success">
                        {auction.finished
                          ? t("profileUi.winner")
                          : t("profileUi.leading")}
                      </StatusPill>
                    )}
                  </div>
                  <div className="yk-bid-details">
                    <span className="text-karas tabular-nums">
                      {formatKaras(h.amount)}
                    </span>
                    <time
                      dateTime={h.createdAt}
                      className="text-ink-3 tabular-nums"
                    >
                      {h.createdAt
                        ? format.dateTime(new Date(h.createdAt), {
                            hour: "2-digit",
                            minute: "2-digit",
                            timeZone
                          })
                        : h.time}
                    </time>
                  </div>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-4 text-sm text-ink-3">
            {t("profileUi.noBidsStartingPrice", {
              amount: formatKaras(auction.amount)
            })}
          </p>
        )}
      </section>
      {auction.isMystery && (
        <MysteryAuctionHistory key={`${auction.id}:${!!auction.finished}`} />
      )}
    </div>
  );
}
export function ProfileView({
  joined,
  cards,
  isMe = true,
  identifier
}: {
  name?: string;
  joined?: string;
  cards?: CollectedCard[];
  isMe?: boolean;
  identifier?: string;
}) {
  return (
    <ProfileExperience
      key={identifier ?? "self"}
      identifier={isMe ? undefined : identifier}
      collection={cards}
      joined={joined}
    />
  );
}

export function SearchView(
  props: {
    renderCard?: (card: Card) => ReactNode;
    renderActions?: (
      filters: Parameters<typeof getCataloguePage>[0],
      loading: boolean,
      resetPage: () => void
    ) => ReactNode;
    loadPage?: typeof getCataloguePage;
    loadShinyPage?: typeof getCataloguePage;
    previewCategories?: string[];
    pageHeading?: ReactNode;
  } = {}
) {
  return (
    <Suspense fallback={null}>
      <SearchViewFromUrl {...props} />
    </Suspense>
  );
}

function SearchViewFromUrl(props: Parameters<typeof SearchView>[0]) {
  const params = useSearchParams();
  const category = params.get("category") ?? "";
  const query = params.get("q") ?? "";
  return (
    <SearchViewContent
      key={JSON.stringify([category, query])}
      {...props}
      initialCategory={category}
      initialQuery={query}
    />
  );
}

function SearchViewContent({
  loadPage: normalPage = getCataloguePage,
  loadShinyPage,
  renderCard,
  renderActions,
  initialCategory = "",
  initialQuery = "",
  previewCategories,
  pageHeading
}: Parameters<typeof SearchView>[0] & {
  initialCategory?: string;
  initialQuery?: string;
} = {}) {
  const tError = useTranslations();
  const tv = useTranslations("catalogueUi");
  const grid = useCatalogueGrid();
  const { filtersRef, gridRef, pageSize } = grid;
  const [categories, setCategories] = useState<string[]>(
    previewCategories ?? []
  );
  const [query, setQuery] = useState(initialQuery);
  const [category, setCategory] = useState<string[]>(
    initialCategory ? [initialCategory] : []
  );
  const [rarity, setRarity] = useState<Rarity[]>([]);
  const [pageOffset, setPageOffset] = useState(0);
  const page = Math.floor(pageOffset / pageSize) + 1;
  const [selected, setSelected] = useState<Card | null>(null);
  const [shinyOnly, setShinyOnly] = useState(false);
  const loadPage = shinyOnly && loadShinyPage ? loadShinyPage : normalPage;
  const [results, setResults] = useState<CatalogueResultCard[]>([]);
  const [total, setTotal] = useState(0);
  const [searching, setSearching] = useState(true);
  const [searchError, setSearchError] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  useEffect(() => {
    if (previewCategories) return;
    let active = true;
    void getGameInfo().then(
      info => {
        if (active) setCategories(info.categories);
      },
      () => {}
    );
    return () => {
      active = false;
    };
  }, [previewCategories]);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(
      () =>
        void loadPage({ query, category, rarity, page, pageSize })
          .then(
            value => {
              if (active) {
                setResults(value.cards);
                setTotal(value.total);
                setSearchError("");
              }
            },
            () => {
              if (active)
                setSearchError(
                  "catalogueUi.theCatalogIsTemporarilyUnavailable"
                );
            }
          )
          .finally(() => {
            if (active) setSearching(false);
          }),
      250
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, category, rarity, page, pageSize, loadPage]);
  const resetPage = () => {
    setPageOffset(0);
    setSearching(true);
    setSearchError("");
  };
  const filters = (
    <>
      <button
        type="button"
        className="yk-filter-reset"
        disabled={!(query || category.length || rarity.length || shinyOnly)}
        onClick={() => {
          if (shinyOnly) setResults([]);
          setShinyOnly(false);
          setQuery("");
          setCategory([]);
          setRarity([]);
          resetPage();
        }}
      >
        <FilterResetIcon />
        {tv("resetFilters")}
      </button>
      <div className="yk-filter-search">
        <FilterSearchIcon />
        <label className="sr-only" htmlFor="catalogue-query">
          {tv("searchCatalog")}
        </label>
        <input
          id="catalogue-query"
          type="search"
          value={query}
          onChange={e => {
            setQuery(e.target.value);
            resetPage();
          }}
          placeholder={tv("search")}
        />
      </div>
      {loadShinyPage && (
        <CatalogueShinyToggle
          active={shinyOnly}
          onClick={() => {
            setShinyOnly(!shinyOnly);
            setResults([]);
            resetPage();
          }}
        />
      )}
      <CatalogueFilterSection title="Rarity" count={rarity.length}>
        <RarityChips
          selected={rarity}
          onToggle={item => {
            setRarity(current => toggleFilterValue(current, item));
            resetPage();
          }}
        />
      </CatalogueFilterSection>
      <CatalogueFilterSection
        title="Category"
        sectionId="catalogue-category"
        count={category.length}
      >
        {categories.map(item => (
          <button
            type="button"
            key={item}
            className="yk-filter-option"
            aria-pressed={category.includes(item)}
            onClick={() => {
              setCategory(current => toggleFilterValue(current, item));
              resetPage();
            }}
          >
            <span className="yk-filter-check" />
            <span>{item}</span>
          </button>
        ))}
      </CatalogueFilterSection>
    </>
  );
  return (
    <section className="yk-catalogue">
      {filtersOpen && (
        <button
          type="button"
          className="yk-filter-backdrop"
          aria-label={tv("closeFilters")}
          onClick={() => setFiltersOpen(false)}
        />
      )}
      <div className="yk-collection-layout yk-catalogue-layout">
        {pageHeading && (
          <header className="yk-catalogue-title">{pageHeading}</header>
        )}
        <aside
          id="catalogue-filters"
          className={`yk-collection-sidebar ${filtersOpen ? "yk-sidebar-open" : ""}`}
          aria-label={tv("catalogFilters")}
        >
          <div className="yk-sidebar-mobile-head">
            <strong>{tv("filters")}</strong>
            <button
              type="button"
              aria-label={tv("closeFilters")}
              onClick={() => setFiltersOpen(false)}
            >
              ×
            </button>
          </div>
          <div className="yk-catalogue-filter-scroll">
            <div ref={filtersRef} className="yk-catalogue-filter-content">
              {filters}
            </div>
          </div>
        </aside>
        <div className="yk-collection-main">
          <div className="yk-catalogue-heading">
            <p role="status" className="yk-catalogue-total">
              {searching
                ? tv("loadingCatalog")
                : searchError
                  ? tv("cardCountUnavailable")
                  : tv("cardCount", { count: total })}
            </p>
            {renderActions?.({ query, category, rarity }, searching, resetPage)}
            <button
              type="button"
              className="yk-mobile-filter-trigger"
              aria-expanded={filtersOpen}
              aria-controls="catalogue-filters"
              onClick={() => setFiltersOpen(true)}
            >
              <svg
                aria-hidden="true"
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="M4 6h16M7 12h10M10 18h4" />
              </svg>
              {tv("filters")}
              {query || category.length || rarity.length || shinyOnly ? (
                <span>•</span>
              ) : null}
            </button>
          </div>
          {searchError && (
            <p role="alert" className="mb-5 text-sm text-danger">
              {tError(gameErrorKey(searchError))}
            </p>
          )}
          {!searching && !searchError && results.length === 0 && (
            <Unavailable>{tv("noCardsMatchTheseFilters")}</Unavailable>
          )}
          <ul
            ref={gridRef}
            id="catalog-cards-list"
            tabIndex={0}
            className="yk-card-grid yk-catalogue-grid"
            aria-label={tv("catalogCards")}
          >
            {results.map(card => (
              <li key={card.id}>
                {renderCard ? (
                  renderCard(card)
                ) : (
                  <button
                    type="button"
                    className="yk-catalogue-card"
                    onClick={() => setSelected(card)}
                    aria-label={tv("viewCard", {
                      name: card.name,
                      rarity: cardRarityLabel(
                        card.rarity,
                        card.shiny,
                        card.isEvolved
                      )
                    })}
                    aria-haspopup="dialog"
                  >
                    <CardShell>
                      <YokaiCard
                        {...card}
                        animated={false}
                        imageSizes="100vw"
                      />
                    </CardShell>
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
        {!searchError && (
          <CardPagination
            page={page}
            total={total}
            pageSize={pageSize}
            scrollTargetId="catalog-cards-list"
            onPageChange={number => {
              setPageOffset((number - 1) * pageSize);
              setSearchError("");
              setSearching(true);
            }}
          >
            <CataloguePageSize grid={grid} resetPage={resetPage} />
          </CardPagination>
        )}
      </div>
      <CatalogueCardModal
        selected={selected}
        onClose={() => setSelected(null)}
      />
    </section>
  );
}

export function FriendsView() {
  const params = useSearchParams();
  const router = useRouter();
  const conversation = params.get("message") ?? undefined;
  function navigateTrades(friendId?: string) {
    if (!friendId) return;
    const query = new URLSearchParams({ ami: friendId });
    router.push(`/trades?${query.toString()}`);
  }
  return (
    <FriendsPanel
      initialConversationId={conversation}
      onTrade={navigateTrades}
      onConversationClose={() => {
        if (conversation) router.replace("/social/friends", { scroll: false });
      }}
    />
  );
}

export function TradesView() {
  const searchParams = useSearchParams();
  return (
    <>
      <TradesPanel
        key={searchParams.toString()}
        initialOfferId={searchParams.get("offre") ?? undefined}
        initialFriendId={searchParams.get("ami") ?? undefined}
        initialRequestedCardId={searchParams.get("carte") ?? undefined}
      />
    </>
  );
}
type WishlistSort = "recent" | "name" | "rarity";
const wishlistRarityRank: Record<Rarity, number> = {
  LR: 0,
  SSR: 1,
  SR: 2,
  R: 3,
  C: 4
};
export function WishlistView({
  previewCards,
  onRemove
}: {
  previewCards?: WishlistCard[];
  onRemove?: (id: string) => Promise<unknown>;
} = {}) {
  const tError = useTranslations();
  const tv = useTranslations("catalogueUi");
  const format = useFormatter();
  const [cards, setCards] = useState<WishlistCard[] | undefined>(previewCards);
  const [selected, setSelected] = useState<Card | null>(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [rarity, setRarity] = useState<Rarity[]>([]);
  const [category, setCategory] = useState<string[]>([]);
  const [sort, setSort] = useState<WishlistSort>("recent");
  const [filtersOpen, setFiltersOpen] = useState(false);
  useEffect(() => {
    if (previewCards) return;
    let active = true;
    void getWishlist().then(
      value => {
        if (active) setCards(value);
      },
      e => {
        if (active)
          setError(
            e instanceof Error
              ? gameErrorKey(e)
              : "catalogueUi.wishlistIndisponible"
          );
      }
    );
    return () => {
      active = false;
    };
  }, [previewCards]);
  const categories = useMemo(
    () =>
      Array.from(new Set((cards ?? []).map(card => card.category))).sort(
        (a, b) => a.localeCompare(b, "en-US")
      ),
    [cards]
  );
  const filteredCards = useMemo(
    () =>
      [...(cards ?? [])]
        .filter(
          card =>
            matchesCardSearch(query, [card.name, card.anime, card.category]) &&
            (!rarity.length || rarity.includes(card.rarity)) &&
            (!category.length || category.includes(card.category))
        )
        .sort((a, b) =>
          sort === "name"
            ? a.name.localeCompare(b.name, "en-US")
            : sort === "rarity"
              ? wishlistRarityRank[a.rarity] - wishlistRarityRank[b.rarity] ||
                a.name.localeCompare(b.name, "en-US")
              : Date.parse(b.createdAt) - Date.parse(a.createdAt)
        ),
    [cards, query, rarity, category, sort]
  );
  const { visibleCards, footer } = useWishlistPagination(
    filteredCards,
    JSON.stringify([query, rarity, category, sort]),
    "wishlist-cards-list"
  );
  const hasCardFilters = Boolean(
    query.trim() || rarity.length || category.length
  );
  const filtered = Boolean(query) || hasCardFilters || sort !== "recent";
  async function remove(id: string) {
    try {
      await (onRemove ? onRemove(id) : liveToggleWishlist(id));
      setCards(current => current?.filter(card => card.id !== id));
      if (selected?.id === id) setSelected(null);
    } catch (e) {
      setError(
        e instanceof Error
          ? gameErrorKey(e)
          : "catalogueUi.couldntRemoveThisCardFromYourWishlist"
      );
    }
  }
  const filters = (
    <>
      <button
        type="button"
        className="yk-filter-reset"
        disabled={!filtered}
        onClick={() => {
          setQuery("");
          setRarity([]);
          setCategory([]);
          setSort("recent");
        }}
      >
        {tv("resetFilters")}
      </button>
      <div className="yk-filter-search">
        <FilterSearchIcon />
        <label className="sr-only" htmlFor="wishlist-query">
          {tv("searchWishlist")}
        </label>
        <input
          id="wishlist-query"
          type="search"
          value={query}
          onChange={event => setQuery(event.target.value)}
          placeholder={tv("search")}
        />
      </div>
      <FilterGroup title={tv("sortBy")}>
        <button
          type="button"
          className="yk-filter-option"
          aria-pressed={sort === "recent"}
          onClick={() => setSort("recent")}
        >
          <span className="yk-filter-check" />
          <span>{tv("recentlyAdded")}</span>
        </button>
        <button
          type="button"
          className="yk-filter-option"
          aria-pressed={sort === "name"}
          onClick={() => setSort("name")}
        >
          <span className="yk-filter-check" />
          <span>{tv("nameAZ")}</span>
        </button>
        <button
          type="button"
          className="yk-filter-option"
          aria-pressed={sort === "rarity"}
          onClick={() => setSort("rarity")}
        >
          <span className="yk-filter-check" />
          <span>{tv("rarity")}</span>
        </button>
      </FilterGroup>
      <CatalogueFilterSection title="Rarity" count={rarity.length}>
        <RarityChips
          selected={rarity}
          onToggle={item =>
            setRarity(current => toggleFilterValue(current, item))
          }
        />
      </CatalogueFilterSection>
      <CatalogueFilterSection title="Category" count={category.length}>
        {categories.map(item => (
          <button
            type="button"
            key={item}
            className="yk-filter-option"
            aria-pressed={category.includes(item)}
            onClick={() =>
              setCategory(current => toggleFilterValue(current, item))
            }
          >
            <span className="yk-filter-check" />
            <span>{item}</span>
          </button>
        ))}
      </CatalogueFilterSection>
    </>
  );
  return (
    <>
      {cards && cards.length > 0 && (
        <div className="yk-wishlist-head">
          <div>
            <p className="font-display text-xl">
              {format.number(cards.length)}{" "}
              {cards.length === 1
                ? tv("countPluralOneCardOtherCards", { count: cards.length })
                : tv("countPluralOneCardOtherCards", { count: cards.length })}
              {tv("onYourWishlist")}
            </p>
            <p className="mt-2 text-sm text-ink-2">
              {tv("getAnAlertWhenOneOfTheseCards")}
            </p>
          </div>
        </div>
      )}
      {error && (
        <p role="alert" className="yk-social-alert mb-5">
          {tError(gameErrorKey(error))}
        </p>
      )}
      {cards === undefined ? (
        <Unavailable>{tv("loadingYourWishlist")}</Unavailable>
      ) : cards.length === 0 ? (
        <div className="yk-wishlist-empty">
          <span aria-hidden="true">☆</span>
          <h2>{tv("yourWishlistIsEmpty")}</h2>
          <p>{tv("addCardsFromTheCatalogOrYourCollection")}</p>
          <Link href="/catalog" className="yk-button yk-button-secondary">
            {tv("exploreCatalog")}
          </Link>
        </div>
      ) : (
        <section className="yk-catalogue">
          <div className="yk-catalogue-heading yk-wishlist-results-heading">
            {hasCardFilters && (
              <div role="status">
                <p className="font-display text-xl">
                  {format.number(filteredCards.length)}{" "}
                  {tv("countPluralOneCardOtherCards", {
                    count: filteredCards.length
                  })}
                </p>
                <p className="mt-1 text-xs text-ink-3">
                  {tv("resultsMatchingYourFilters")}
                </p>
              </div>
            )}
            {!hasCardFilters && (
              <div className="yk-wishlist-default-results">
                <p role="status" className="font-display text-xl">
                  {format.number(filteredCards.length)}{" "}
                  {tv("countPluralOneCardOtherCards", {
                    count: filteredCards.length
                  })}
                </p>
                <p className="mt-1 text-xs text-ink-3">
                  {filtered
                    ? tv("resultsMatchingYourFilters")
                    : tv("allCardsOnYourWishlist")}
                </p>
              </div>
            )}
            <button
              type="button"
              className="yk-mobile-filter-trigger"
              aria-expanded={filtersOpen}
              aria-controls="wishlist-filters"
              onClick={() => setFiltersOpen(true)}
            >
              <svg
                aria-hidden="true"
                width="17"
                height="17"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="M4 6h16M7 12h10M10 18h4" />
              </svg>
              {tv("sortAndFilter")}
              {filtered ? <span>•</span> : null}
            </button>
          </div>
          {filtersOpen && (
            <button
              type="button"
              className="yk-filter-backdrop"
              aria-label={tv("closeFilters")}
              onClick={() => setFiltersOpen(false)}
            />
          )}
          <div className="yk-collection-layout yk-wishlist-layout">
            <aside
              id="wishlist-filters"
              className={`yk-collection-sidebar ${filtersOpen ? "yk-sidebar-open" : ""}`}
              aria-label={tv("wishlistSortingAndFilters")}
            >
              <div className="yk-sidebar-mobile-head">
                <strong>{tv("sortAndFilter")}</strong>
                <button
                  type="button"
                  aria-label={tv("closeFilters")}
                  onClick={() => setFiltersOpen(false)}
                >
                  ×
                </button>
              </div>
              <div className="yk-catalogue-filter-content">{filters}</div>
            </aside>
            <div className="yk-collection-main">
              {filteredCards.length ? (
                <div
                  id="wishlist-cards-list"
                  tabIndex={0}
                  className="yk-card-grid yk-wishlist-grid"
                >
                  {visibleCards.map(card => (
                    <article key={card.id} className="yk-wishlist-item">
                      <button
                        type="button"
                        className="yk-catalogue-card"
                        onClick={() => setSelected(card)}
                        aria-label={tv("viewCard", {
                          name: card.name,
                          rarity: card.rarity
                        })}
                        aria-haspopup="dialog"
                      >
                        <CardShell>
                          <YokaiCard
                            {...card}
                            animated={false}
                            imageSizes="100vw"
                          />
                        </CardShell>
                      </button>
                      <Button
                        variant="danger"
                        onClick={() => void remove(card.id)}
                        aria-label={tv("removeWishlistCard", {
                          name: card.name
                        })}
                      >
                        {tv("remove")}
                      </Button>
                    </article>
                  ))}
                </div>
              ) : (
                <Unavailable>{tv("noCardsMatchTheseFilters")}</Unavailable>
              )}
              {footer}
            </div>
          </div>
        </section>
      )}
      <CatalogueCardModal
        selected={selected}
        onClose={() => setSelected(null)}
        onWishlistChange={(id, wishlisted) => {
          if (!wishlisted) {
            setCards(current => current?.filter(card => card.id !== id));
            setSelected(null);
          }
        }}
      />
    </>
  );
}

export { buildAuctionLists, presentAuction };

const subscribeToStaticSnapshot = () => () => {};

export function CommunityView({
  screen,
  viewerId,
  account,
  name,
  joined,
  isMe = true,
  playerId,
  auctionId,
  pageHeading,
  children
}: {
  children?: ReactNode;
  pageHeading?: ReactNode;
  screen: CommunityScreen;
  viewerId?: string;
  account: ReactNode;
  name?: string;
  joined?: string;
  isMe?: boolean;
  playerId?: string;
  auctionId?: string;
}) {
  const tError = useTranslations();
  const tv = useTranslations("catalogueUi");
  const router = useRouter();
  const returningToMarket = useSyncExternalStore(
    subscribeToStaticSnapshot,
    () => screen === "auction" && Boolean(readMarketReturn()),
    () => false
  );
  const [collection, setCollection] = useState<CollectedCard[]>();
  const [error, setError] = useState("");
  const [karas, setKaras] = useState<number>();
  const [viewer, setViewer] = useState<string>();
  const [auction, setAuction] = useState<AuctionDetail>();
  const [bidSyncing, setBidSyncing] = useState(false);
  const auctionRead = useRef(0);
  const mutation = useRef(false);
  const settled =
    auction?.id === auctionId && !!auction && auction.status !== "active";
  const [, setClock] = useState(0);
  const [extensionMinutes, setExtensionMinutes] = useState(0);
  const lastEndsAt = useRef<{ id: string; endsAt: string } | undefined>(
    undefined
  );
  const extensionTimer = useRef<number | undefined>(undefined);
  const viewerRef = useRef<string | undefined>(undefined);
  const auctionRef = useRef<AuctionDetail | undefined>(undefined);
  // Presentation only: flags the notice when the server-provided endsAt moves later (anti-snipe already applied by place_bid).
  const receiveAuction = useCallback((next: AuctionDetail) => {
    const previous = lastEndsAt.current;
    const scopes = auctionReconciliationScopes(
      auctionRef.current ? [auctionRef.current] : [],
      [next],
      viewerRef.current
    );
    auctionRef.current = next;
    if (scopes.length) invalidatePlayerSnapshots(scopes);
    lastEndsAt.current = { id: next.id, endsAt: next.endsAt };
    setBidSyncing(false);
    setAuction(next);
    setKaras(next.balance);
    if (
      previous?.id === next.id &&
      next.status === "active" &&
      Date.parse(next.endsAt) > Date.parse(previous.endsAt)
    ) {
      setExtensionMinutes(
        Math.max(
          1,
          Math.round(
            (Date.parse(next.endsAt) - Date.parse(previous.endsAt)) / 60000
          )
        )
      );
      window.clearTimeout(extensionTimer.current);
      extensionTimer.current = window.setTimeout(
        () => setExtensionMinutes(0),
        animation.market.extensionNotice
      );
    } else if (previous?.id !== next.id) {
      window.clearTimeout(extensionTimer.current);
      setExtensionMinutes(0);
    }
  }, []);
  useEffect(() => () => window.clearTimeout(extensionTimer.current), []);
  useEffect(() => {
    if (screen !== "market" && screen !== "auction") return;
    if (screen === "auction" && settled) return;
    return startVisiblePolling(resumed => {
      if (!resumed) setClock(value => value + 1);
    }, 1000);
  }, [screen, settled]);
  useEffect(() => {
    let active = true;
    void getGameInfo().then(
      info => {
        if (active) {
          viewerRef.current = info.user.id;
          setKaras(info.karasBalance);
          setViewer(info.user.id);
        }
      },
      () => {
        if (active)
          setError("Couldn't load your balance. Please try again later.");
      }
    );
    if (screen === "profile" && isMe)
      void getProfileEditorCollection().then(
        data => {
          if (active) setCollection(data);
        },
        () => {
          if (active)
            setError("Couldn't load your collection. Please try again later.");
        }
      );
    if (screen === "auction" && auctionId) {
      const read = ++auctionRead.current;
      void getAuction(auctionId).then(
        data => {
          if (active && read === auctionRead.current) receiveAuction(data);
        },
        e => {
          if (active && read === auctionRead.current)
            setError(
              e instanceof Error ? e.message : "Couldn't load this auction."
            );
        }
      );
    }
    return () => {
      active = false;
    };
  }, [screen, isMe, playerId, auctionId, receiveAuction]);
  useEffect(() => {
    if (screen !== "auction" || settled) return;
    let active = true;
    let loading = false;
    const refresh = async () => {
      if (loading || document.visibilityState === "hidden") return;
      loading = true;
      try {
        if (auctionId && !mutation.current) {
          const read = ++auctionRead.current;
          const next = await getAuction(auctionId);
          if (active && read === auctionRead.current) receiveAuction(next);
        }
      } catch (error) {
        if (process.env.NODE_ENV !== "production")
          console.error("[market] automatic refresh failed", error);
      } finally {
        loading = false;
      }
    };
    // Live bidding stays at 3 s while visible. The auction effect above already
    // loads it on open, so skip the helper's first immediate read.
    let skipFirst = !document.hidden;
    const stop = startVisiblePolling(() => {
      if (skipFirst) skipFirst = false;
      else void refresh();
    }, 3000);
    return () => {
      active = false;
      stop();
    };
  }, [screen, auctionId, receiveAuction, settled]);
  useEffect(() => {
    let active = true;
    const unsubscribe = subscribePlayerSnapshotInvalidation(scopes => {
      if (scopes.includes("balance"))
        void getGameInfo().then(
          info => {
            if (active) setKaras(info.karasBalance);
          },
          () => undefined
        );
      if (scopes.includes("collection") && screen === "profile" && isMe)
        void getProfileEditorCollection().then(
          cards => {
            if (active) setCollection(cards);
          },
          () => undefined
        );
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [screen, isMe]);
  const feed = useNotificationFeed(true, undefined, true);
  async function refreshAuction() {
    if (!auctionId) return;
    const read = ++auctionRead.current;
    const updated = await getAuction(auctionId);
    if (read === auctionRead.current) receiveAuction(updated);
  }
  async function watchAuction() {
    if (!auction) return;
    try {
      ++auctionRead.current;
      await toggleWatch(auction.id);
      await refreshAuction();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Couldn't update your watchlist."
      );
    }
  }
  const [overline, title] =
    screen === "events"
      ? [tError("events.overline"), tError("events.title")]
      : screen === "search"
        ? [tv("catalogOverline"), tv("catalogTitle")]
        : screen === "wishlist"
          ? [tv("wishlistOverline"), tv("wishlistTitle")]
          : screen === "profile"
            ? [tError("profileUi.collector"), tError("profileUi.myProfile")]
            : screen === "friends" || screen === "feed"
              ? [
                  tError("socialFriends.overline"),
                  tError(
                    screen === "feed" ? "topbar.social" : "socialFriends.title"
                  )
                ]
              : screen === "auction"
                ? [
                    tError("market.auctionOverline"),
                    tError("market.auctionTitle")
                  ]
                : headings[screen];
  const notificationItems = useNotificationItems(feed.notifications ?? []);
  const isSocialPage =
    screen === "friends" || screen === "feed" || screen === "trades";
  const isCardBrowse =
    screen === "search" || screen === "market" || screen === "wishlist";
  const pageWidth =
    isCardBrowse || screen === "events"
      ? "yk-card-browse-page"
      : isSocialPage || screen === "auction"
        ? "max-w-[var(--layout-collection-max)]"
        : "max-w-6xl";
  return (
    <>
      <Topbar
        view={
          screen === "auction" && (auction?.isMystery || auction?.isBlackMarket)
            ? "events"
            : screen
        }
        account={account}
        name={isMe ? name : undefined}
        karas={karas}
        notifications={notificationItems}
        notificationUnread={feed.unread}
        onNotificationPanel={feed.setPanelOpen}
        progressUnread={feed.progressUnread}
        notificationError={feed.error || undefined}
        onRetryNotifications={feed.retry}
        onRefreshNotifications={() => void feed.refresh()}
        onReadAll={async () => {
          await markNotificationRead();
          feed.markAllRead();
        }}
        onOpenNotification={async (id, href) => {
          await markNotificationRead(id);
          window.location.assign(href);
        }}
      />
      <main
        id="main-content"
        className={`${isSocialPage ? "yk-social-page" : ""} mx-auto w-full ${pageWidth} px-6 py-10`}
      >
        {(screen === "search" || screen === "wishlist") && (
          <header className="yk-explore-heading">
            <div>
              <p className="eyebrow">{overline}</p>
              <h1 className="yk-title mt-3">{title}</h1>
            </div>
            <ExploreNavigation view={screen} />
          </header>
        )}
        {screen !== "market" &&
          screen !== "search" &&
          screen !== "wishlist" &&
          screen !== "events" &&
          !(screen === "auction" && auction?.isMystery) && (
            <div>
              {screen === "auction" && (
                <Link
                  href={auction?.isBlackMarket ? "/black-market" : "/market"}
                  scroll={!returningToMarket}
                  className="yk-back-link"
                >
                  {tError(
                    auction?.isBlackMarket
                      ? "blackMarket.backToMarket"
                      : "market.back"
                  )}
                </Link>
              )}
              <p className="eyebrow">
                {screen === "auction" && auction?.isBlackMarket
                  ? tError("blackMarket.title")
                  : overline}
              </p>
              <h1 className="yk-title mt-3">
                {screen === "profile" && !isMe
                  ? tError("profileUi.playerProfile")
                  : title}
              </h1>
            </div>
          )}
        {error && (
          <p
            role="alert"
            className="my-6 rounded-panel border border-danger/40 bg-danger/10 p-5 text-sm text-danger-ink"
          >
            {screen === "search" || screen === "wishlist"
              ? tError(gameErrorKey(error))
              : tError(gameErrorKey(error))}
          </p>
        )}
        <div
          className={
            screen === "market" || screen === "search"
              ? undefined
              : screen === "friends" || screen === "feed" || screen === "trades"
                ? "yk-social-page-content mt-4"
                : screen === "events"
                  ? undefined
                  : "mt-8"
          }
        >
          {screen === "profile" && (
            <ProfileView
              name={name}
              joined={joined}
              cards={collection}
              isMe={isMe}
              identifier={playerId}
            />
          )}
          {screen === "friends" && (children ?? <FriendsView />)}
          {screen === "feed" && children}
          {screen === "events" && <EventsHub />}
          {screen === "market" &&
            (children ? (
              children
            ) : (
              <MarketListings
                view={MarketView}
                buildAuctionLists={buildAuctionLists}
                viewerId={viewerId ?? viewer}
                pageHeading={pageHeading}
                onError={setError}
              />
            ))}
          {screen === "auction" && (
            <AuctionView
              auction={
                auction && {
                  ...presentAuction(auction, viewer),
                  bidSyncing,
                  extended: extensionMinutes > 0,
                  extensionMinutes
                }
              }
              onBid={
                auctionId
                  ? async amount => {
                      // A read started before the write cannot supersede its receipt.
                      mutation.current = true;
                      ++auctionRead.current;
                      try {
                        let receipt;
                        try {
                          receipt = await placeBid(auctionId, amount);
                        } catch (error) {
                          // Preserve the actual rejection if the follow-up read also fails.
                          await refreshAuction().catch(() => undefined);
                          throw error;
                        }
                        const current = auctionRef.current;
                        if (current?.id !== auctionId) return;
                        ++auctionRead.current;
                        if (current.isBlackMarket && receipt) {
                          receiveAuction({
                            ...current,
                            amount: receipt.currentPrice,
                            endsAt: receipt.endsAt,
                            balance: receipt.balance,
                            buyerId: viewer,
                            hasBid: true,
                            bids: current.bids + 1
                          });
                        }
                        // A failed read cannot turn an accepted bid into a failed bid.
                        try {
                          await refreshAuction();
                        } catch {
                          if (auctionRef.current?.id === auctionId)
                            setBidSyncing(true);
                        }
                      } finally {
                        mutation.current = false;
                      }
                    }
                  : undefined
              }
              onCancel={
                auction &&
                auction.status === "active" &&
                !auction.isBlackMarket &&
                auction.sellerId === viewer
                  ? async () => {
                      await cancelAuction(auction.id);
                      router.push("/collection");
                    }
                  : undefined
              }
              onToggleWatch={auction ? watchAuction : undefined}
            />
          )}{" "}
          {screen === "search" && (
            <SearchView loadShinyPage={getShinyCataloguePage} />
          )}
          {screen === "trades" && <TradesView />}
          {screen === "wishlist" && <WishlistView />}
        </div>
      </main>
    </>
  );
}
import { StyledPlayerName } from "@/components/styled-player-name";
