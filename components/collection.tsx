"use client";
import { MasterWarning } from "@/components/trade-card-effects";
import { CardPagination } from "@/components/browse-footer";
import {
  CommerceNotice,
  useCommerceAccess
} from "@/components/commerce-access";
import { CardRequests, CreateRequest } from "@/components/market-requests";
import { formatLicenseName } from "@/lib/ui/license-name";
import { gameErrorKey } from "@/i18n/game-messages";
import { useTranslations, useFormatter } from "next-intl";

import { BinderAlbumTile } from "@/components/binder-album-tile";
import { BinderPrestigePanel } from "@/components/binder-prestige";
import {
  hasPrestige,
  prestigeActive,
  masterCardFor,
  type SetMasterCard,
  type BoardPreview,
  type AdvancePrestige
} from "@/lib/ui/binder-prestige";
import { CollectionCoverEditor } from "@/components/collection-cover-editor";
import { binderCover, binderHref } from "@/lib/ui/binder-discovery";
import { BinderFavoriteReview } from "@/components/binder-favorite-review";
import { LicenseFolderManager } from "@/components/license-folders";

import { cardRarityLabel } from "@/lib/ui/card-rarity-label";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useProAccess, ProFeatureNotice } from "@/components/pro-access";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { CollectionVisit } from "@/components/mystery-cards/visit";
import type {
  Card,
  CardFilter,
  CollectedCard,
  Folder,
  PaniniAlbumCardPage,
  PaniniAlbumPage,
  Rarity
} from "@/lib/data/cards";
import {
  Button,
  Chip,
  Feedback,
  Karas,
  Modal,
  Toast,
  SelectionBar,
  SelectionModeButton
} from "@/components/ui";
import {
  isBlackoutCard,
  isChristmasEditionCard,
  MysteryEdition,
  YokaiCard
} from "@/components/yokai-card";
import { CardCosmeticEntry } from "@/components/card-cosmetic-editor";
import { CardCustomizer } from "@/components/card-customizer";
import { createClient } from "@/utils/supabase/client";
import { subscribePlayerSnapshotInvalidation } from "@/lib/data/player-state";
import {
  cosmeticLabelRarity,
  canEquipCardCosmetic,
  cosmeticCollectionHref,
  cosmeticNameId,
  normalizeCardCosmetics,
  readCosmeticCollectionFilter,
  type CardCosmeticChanges,
  type CardCosmeticInventory,
  type CosmeticCollectionFilter,
  type CardCosmeticShop
} from "@/lib/ui/card-cosmetics";
import { CardShell } from "@/components/card-shell";
import { CollectionLoading } from "@/components/collection-loading";
import { CollectionDiscardReview } from "@/components/collection-discard-review";
import { CardShareButton, MyCardShares } from "@/components/card-sharing";
import { CardReportButton } from "@/components/card-report-button";
import { CatalogueCardModal } from "@/components/catalogue-card-modal";
import {
  BINDER_CARD_PAGE_SIZES,
  CARD_PAGE_SIZES,
  DEFAULT_CARD_PAGE_SIZE,
  pageSizeForCollectionHeight
} from "@/lib/ui/pagination";
import {
  COLLECTION_SORTS,
  isCollectionSort,
  type CollectionSort
} from "@/lib/ui/collection-sort";
import { toggleFilterValue } from "@/lib/ui/card-search";
import { filterCollection } from "@/lib/ui/collection-filter";
import {
  loadBinderSelection,
  loadBinderDuplicates,
  type BinderDuplicates,
  loadCollectionSelection,
  selectableCopies,
  unlockableCopies
} from "@/lib/ui/collection-selection";
import type { ServerCopy } from "@/lib/data/collection-pages";
import {
  useCollectionGroupCopies,
  useCollectionPages,
  type CollectionPagesSource
} from "@/lib/ui/collection-pages";
import {
  FilterSection,
  RarityChips,
  FilterResetIcon,
  FilterSearchIcon
} from "@/components/collection-filters";
import {
  evolutionEditions,
  orderEvolutionCopies
} from "@/lib/ui/evolution-images";
import {
  useEditionCheck,
  EditionCheckStatus
} from "@/components/edition-check";
import { useCollectionSort } from "@/hooks/use-collection-sort";
import { addBinderToWishlist, getCardDiscovery } from "@/lib/data/wishlist";
import {
  collectionGroupKey,
  tradePickerKey,
  withEditionOrigins,
  consumableCopies,
  groupCollection,
  type CollectionGroup
} from "@/lib/ui/collection-groups";
import type { FirstLrCopySource } from "@/lib/data/first-lr-copies";

const LiveMysteryCard = lazy(() => import("@/components/mystery-cards/reveal"));
const LiveCertificate = lazy(
  () => import("@/components/mystery-cards/certificate")
);
const mysteryPlaceholder = (
  <div aria-busy="true" className="aspect-[5/7] rounded-xl bg-veil" />
);

// Optional display metadata, separate from the existing business types.
export type CollectionPresentation = {
  number?: string;
  isNew?: boolean;
  frozen?: { remaining: string };
  auctionId?: string;
  marketValue?: number | null;
  destructionValue?: number;
};
const rarityText = {
  C: "text-rarity-c",
  R: "text-rarity-r",
  SR: "text-rarity-sr",
  SSR: "text-rarity-ssr",
  LR: "text-rarity-lr"
};
// Karas credited by a single destruction, as already announced in the confirmation modal.
const DESTRUCTION_KARAS: Record<Rarity, number> = {
  C: 1,
  R: 2,
  SR: 3,
  SSR: 4,
  LR: 5
};
const COLLECTION_CARD_IMAGE_SIZES =
  "(max-width: 640px) 46vw, (max-width: 1024px) 30vw, 190px";

// Sidebar counts need distinct variants, without sorting every copy again.
function countGroups(cards: CollectedCard[]) {
  return new Set(cards.map(collectionGroupKey)).size;
}

function ProtectedIcon({
  size = 14,
  open = false
}: {
  size?: number;
  open?: boolean;
}) {
  const shackle = open ? "M8 10V7a4 4 0 0 1 8 0" : "M8 10V7a4 4 0 0 1 8 0v3";
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <g stroke="rgba(2,0,15,.95)" strokeWidth="5">
        <rect x="5" y="10" width="14" height="11" rx="2" />
        <path d={shackle} />
        <path d="M12 14v3" />
      </g>
      <g stroke="currentColor" strokeWidth="2">
        <rect x="5" y="10" width="14" height="11" rx="2" />
        <path d={shackle} />
        <path d="M12 14v3" />
      </g>
    </svg>
  );
}

function AuctionIcon({ size = 14 }: { size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="m14 5 5 5M12 7l5 5M3 21l8-8M6 18l-3-3M14 3l7 7-4 4-7-7 4-4Z" />
      <path d="M12 21h9" />
    </svg>
  );
}

function CollectionCardMeta({
  instanceIds,
  edition
}: {
  instanceIds: readonly string[];
  edition?: "blackout" | "christmas";
}) {
  const t = useTranslations("collectionShared");
  const key = instanceIds.join(",");
  const [sources, setSources] = useState<
    Record<string, FirstLrCopySource | undefined>
  >({});
  const source = sources[key];
  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    void import("@/lib/data/first-lr-copies")
      .then(store => {
        if (cancelled) return;
        const ids = [...new Set(key.split(","))];
        const publish = () => {
          if (!cancelled) {
            setSources(current => ({
              ...current,
              [key]: store.firstLrCopySource(ids)
            }));
          }
        };
        unsubscribe = store.subscribeFirstLrCopies(ids, publish);
        publish();
        store.requestFirstLrCopies(ids);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [key]);
  if (!source && !edition) return null;
  return (
    <div className="yk-collection-card-meta text-[11px] font-semibold">
      {edition === "blackout" && (
        <p className="yk-collection-blackout-label">{t("blackFriday2026")}</p>
      )}
      {edition === "christmas" && (
        <p className="yk-collection-christmas-label">{t("christmas2026")}</p>
      )}
      {source && <p className="text-rarity-lr">{t("firstLrBadge")}</p>}
    </div>
  );
}

function savedCopies(displayStorageKey: string): Record<string, string> {
  try {
    const saved = JSON.parse(localStorage.getItem(displayStorageKey) ?? "{}");
    if (saved && typeof saved === "object" && !Array.isArray(saved))
      return Object.fromEntries(
        Object.entries(saved).filter(([, id]) => typeof id === "string")
      ) as Record<string, string>;
  } catch {
    /* No storage during SSR or in restricted browsers. */
  }
  return {};
}
const emptyPresentation: Record<string, CollectionPresentation> = {};
const emptyFolders: Folder[] = [];
export function CollectionView({
  cards,
  recipientName,
  recipientOwnedVariants,
  loading = false,
  loadError,
  onRetryLoad,
  categories,
  presentation = emptyPresentation,
  readOnly = false,
  previewOnly = false,
  renderPreviewCard,
  renderPreviewCertificate,
  onPreviewAction,
  adminRemoval = false,
  tradeHref,
  renderCardControls,
  folders = emptyFolders,
  detailOnly = false,
  initialSelectedId = null,
  onDetailClose,
  onCreateFolder,
  onDeleteFolder,
  onMoveCard,
  onMoveCards,
  onSetLocked,
  onLockCards,
  onUnlockCards,
  onCreateAuction,
  onEvolve,
  onSetCustomImage,
  onDiscard,
  onDiscardMany,
  onRequestSold,
  onCardsRemoved,
  loadPaniniAlbums,
  loadPaniniAlbumCards,
  previewPrestige,
  previewBoard,
  previewMasterCard,
  onSetPaniniAlbumFavorite,
  onResolveBinderFavorite,
  loadCardDiscovery = getCardDiscovery,
  pageHeading,
  pages
}: {
  cards: CollectedCard[];
  // #388: when set, read one page of groups from the server instead of
  // filtering `cards` (which is then empty).
  pages?: CollectionPagesSource;
  loading?: boolean;
  loadError?: string;
  onRetryLoad?: () => void;
  categories: string[];
  presentation?: Record<string, CollectionPresentation>;
  totals?: Partial<Record<Rarity, number>>;
  readOnly?: boolean;
  previewOnly?: boolean;
  renderPreviewCard?: (
    card: CollectedCard,
    open?: () => void
  ) => React.ReactNode;
  renderPreviewCertificate?: (card: CollectedCard) => React.ReactNode;
  onPreviewAction?: () => void;
  adminRemoval?: boolean;
  tradeHref?: (card: CollectedCard) => string;
  // Optional trade controls sit beside the standard card button, never inside it.
  recipientName?: string;
  recipientOwnedVariants?: ReadonlyMap<string, number>;
  renderCardControls?: (group: CollectionGroup) => React.ReactNode;
  folders?: Folder[];
  detailOnly?: boolean;
  initialSelectedId?: string | null;
  onDetailClose?: () => void;
  onCreateFolder?: (name: string) => Promise<void>;
  onDeleteFolder?: (folderId: string) => Promise<void>;
  onMoveCard?: (instanceId: string, folderId: string | null) => Promise<void>;
  onMoveCards?: (
    instanceIds: string[],
    folderId: string | null
  ) => Promise<void>;
  onSetLocked?: (instanceId: string, locked: boolean) => Promise<void>;
  onLockCards?: (instanceIds: string[]) => Promise<void>;
  onUnlockCards?: (instanceIds: string[]) => Promise<void>;
  onCreateAuction?: (
    instanceId: string,
    startingPrice: number,
    durationMinutes: number
  ) => Promise<void>;
  onEvolve?: (instanceIds: string[]) => Promise<CollectedCard>;
  onSetCustomImage?: (
    instanceId: string,
    imageUrl: string | null
  ) => Promise<void>;
  onDiscard?: (instanceId: string) => Promise<void>;
  onDiscardMany?: (instanceIds: string[]) => Promise<void>;
  onRequestSold?: (id: string) => void;
  onCardsRemoved?: (instanceIds: string[]) => void;
  loadPaniniAlbums?: (options: {
    query?: string;
    category?: CardFilter;
    favoritesOnly?: boolean;
    completedOnly?: boolean;
    page?: number;
    pageSize?: number;
  }) => Promise<PaniniAlbumPage>;
  loadPaniniAlbumCards?: (options: {
    license: string;
    query?: string;
    category?: CardFilter;
    rarity?: CardFilter;
    ownedOnly?: boolean;
    requestableOnly?: boolean;
    page?: number;
    pageSize?: number;
    sort?: CollectionSort;
  }) => Promise<PaniniAlbumCardPage>;
  previewPrestige?: AdvancePrestige;
  previewBoard?: BoardPreview;
  previewMasterCard?: SetMasterCard;
  onSetPaniniAlbumFavorite?: (
    license: string,
    favorite: boolean
  ) => Promise<void>;
  onResolveBinderFavorite?: (license: string, keys: string[]) => Promise<void>;
  pageHeading?: React.ReactNode;
  loadCardDiscovery?: (
    cardId: string
  ) => Promise<{ marketValue: number | null }>;
}) {
  const tError = useTranslations();
  const tc = useTranslations("collectionUi");
  const tCosmetic = useTranslations("cosmeticShop");
  const tf = useTranslations("licenseFolders");
  const format = useFormatter();
  const formatDate = (value: string, long = false) =>
    format.dateTime(new Date(value), {
      dateStyle: long ? "long" : "medium",
      timeZone: Intl.DateTimeFormat("en-US").resolvedOptions().timeZone
    });
  const pathname = usePathname();
  const displayStorageKey = `yokkai:collection-display:${pathname ?? "/collection"}`;
  const visitor = pages?.adapter.visitor;
  const [displayedCopies, setDisplayedCopies] = useState<
    Record<string, string>
  >(() => (visitor ? savedCopies(displayStorageKey) : {}));
  useEffect(() => {
    if (visitor) return;
    const frame = window.setTimeout(() =>
      setDisplayedCopies(savedCopies(displayStorageKey))
    );
    return () => window.clearTimeout(frame);
  }, [displayStorageKey, visitor]);
  const proAccess = useProAccess();
  const localPreview = previewOnly && process.env.NODE_ENV === "development";
  const previewAction = localPreview ? onPreviewAction : undefined;
  const prestigePreview = localPreview && !!previewPrestige;
  const [previewRequest, setPreviewRequest] = useState(false);
  const [cardCosmetics, setCardCosmetics] =
    useState<CardCosmeticInventory | null>(null);
  const [cosmeticFilter, setCosmeticFilter] =
    useState<CosmeticCollectionFilter | null>(null);
  const [cosmeticPageRevision, setCosmeticPageRevision] = useState(0);
  const [customizing, setCustomizing] = useState(false);
  const [cosmeticBusy, setCosmeticBusy] = useState(false);
  const [cosmeticPreview, setCosmeticPreview] = useState<CardCosmeticChanges>();
  const [customizeActions, setCustomizeActions] =
    useState<HTMLDivElement | null>(null);
  const [cosmeticOffers, setCosmeticOffers] = useState<
    CardCosmeticShop["items"]
  >([]);
  const customizeButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (readOnly || localPreview || pathname !== "/collection") return;
    let request: AbortController | undefined;
    const loadInventory = () => {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      void createClient()
        .rpc("get_my_card_cosmetics")
        .abortSignal(controller.signal)
        .then(({ data, error }) => {
          if (!controller.signal.aborted && !error && data)
            setCardCosmetics(data as CardCosmeticInventory);
        });
    };
    loadInventory();
    const unsubscribe = subscribePlayerSnapshotInvalidation(
      (scopes, reason) => {
        if (reason !== "lock" && scopes.includes("collection")) loadInventory();
      }
    );
    return () => {
      request?.abort();
      unsubscribe();
    };
  }, [readOnly, localPreview, pathname]);
  useEffect(() => {
    if (!customizing) return;
    const controller = new AbortController();
    void createClient()
      .rpc("get_card_cosmetic_shop")
      .abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (!controller.signal.aborted && !error && data)
          setCosmeticOffers((data as CardCosmeticShop).items);
      });
    return () => controller.abort();
  }, [customizing]);

  const commerce = useCommerceAccess(
    !localPreview && !readOnly && !!onCreateAuction
  );
  const pro = proAccess || localPreview;
  const profileIdentifier = pathname?.startsWith("/profile/")
    ? decodeURIComponent(pathname.slice("/profile/".length))
    : undefined;
  const resolvedTradeHref =
    tradeHref ??
    (readOnly && profileIdentifier
      ? (card: CollectedCard) =>
          `/trades?ami=${encodeURIComponent(profileIdentifier)}&carte=${encodeURIComponent(card.instanceId)}`
      : undefined);
  const [category, setCategory] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [rarity, setRarity] = useState<Rarity[]>([]);
  const [shinyOnly, setShinyOnly] = useState(false);
  const [folder, setFolder] = useState<string | "unfiled" | "">("");
  const [auctionOnly, setAuctionOnly] = useState(false);
  const [lockedOnly, setLockedOnly] = useState(false);
  const [unlockedOnly, setUnlockedOnly] = useState(false);
  const [lockDialog, setLockDialog] = useState<{
    action: "lock" | "unlock";
    cards: CollectedCard[];
  } | null>(null);
  const [lockNotice, setLockNotice] = useState("");
  const [unlockError, setUnlockError] = useState("");
  const [missingOnly, setMissingOnly] = useState(false);
  const [duplicatesOnly, setDuplicatesOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [sort, setSort] = useCollectionSort();
  const [autoPageSize, setAutoPageSize] = useState<number>(
    DEFAULT_CARD_PAGE_SIZE
  );
  const [manualPageSize, setManualPageSize] = useState<number | null>(null);
  const pageSize = manualPageSize ?? autoPageSize;
  const showAutoSize = autoPageSize !== DEFAULT_CARD_PAGE_SIZE;
  const sidebarRef = useRef<HTMLElement>(null);
  const cardsGridRef = useRef<HTMLUListElement>(null);
  const [folderName, setFolderName] = useState("");
  const [showFolderCreator, setShowFolderCreator] = useState(false);
  const [folderBusy, setFolderBusy] = useState(false);
  const [folderError, setFolderError] = useState("");
  const [removingFolder, setRemovingFolder] = useState<Folder | null>(null);
  const [folderDeleteFailed, setFolderDeleteFailed] = useState(false);
  const [auctionPrice, setAuctionPrice] = useState("10");
  const [auctionDuration, setAuctionDuration] = useState("60");
  const [auctionBusy, setAuctionBusy] = useState(false);
  const [auctionOpen, setAuctionOpen] = useState(false);
  const [auctionDone, setAuctionDone] = useState(false);
  const [auctionError, setAuctionError] = useState("");
  const [auctionSuggestion, setAuctionSuggestion] = useState<number | null>(
    null
  );
  const [auctionSuggestionBusy, setAuctionSuggestionBusy] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [selectedId, setSelectedId] = useState<string | null>(
    initialSelectedId
  );
  const [evolving, setEvolving] = useState(false);
  const [evolveConfirm, setEvolveConfirm] = useState(false);
  const [acceptedEditions, setAcceptedEditions] = useState("");
  const [evolutionSelection, setEvolutionSelection] = useState<Set<string>>(
    new Set()
  );
  const [evolutionError, setEvolutionError] = useState("");
  const [evolutionImageSourceId, setEvolutionImageSourceId] = useState<
    string | null
  >(null);
  const [customImageUrl, setCustomImageUrl] = useState("");
  const [imageBusy, setImageBusy] = useState(false);
  const [imageError, setImageError] = useState("");
  const [lockBusy, setLockBusy] = useState(false);
  const [lockError, setLockError] = useState("");
  const [acceptedDiscard, setAcceptedDiscard] = useState("");
  const [discardConfirm, setDiscardConfirm] = useState(false);
  const [discardQuantity, setDiscardQuantity] = useState(1);
  const [discardBusy, setDiscardBusy] = useState(false);
  const [discardError, setDiscardError] = useState("");
  const [bulkDiscardBusy, setBulkDiscardBusy] = useState(false);
  const [bulkDiscardConfirm, setBulkDiscardConfirm] = useState(false);
  const [bulkDiscardError, setBulkDiscardError] = useState("");
  const [bulkFolderTarget, setBulkFolderTarget] = useState("");
  const [bulkFolderBusy, setBulkFolderBusy] = useState(false);
  const [bulkFolderError, setBulkFolderError] = useState("");
  const [bulkLockBusy, setBulkLockBusy] = useState(false);
  const [bulkLockError, setBulkLockError] = useState("");
  const [selectionLoad, setSelectionLoad] = useState<{
    scope: string;
    busy: boolean;
    error?: string;
  } | null>(null);
  const selectionRequest = useRef(0);
  const selectionLifetime = useRef({ active: true });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [viewMode, setViewMode] = useState<"grid" | "panini" | null>(
    readOnly ? "grid" : null
  );
  const [selectedLicense, setSelectedLicense] = useState<string | null>(null);
  const [linkedBinderName, setLinkedBinderName] = useState("");
  const [requestableOnly, setRequestableOnly] = useState(false);
  const [requestRevision, setRequestRevision] = useState(0);
  const refreshRequestable = () => {
    if (requestableOnly) setRequestRevision(n => n + 1);
  };
  const [completedOnly, setCompletedOnly] = useState(false);
  const td = useTranslations("binderDiscovery");
  useEffect(() => {
    if (readOnly) return;
    const sync = () => {
      setRequestableOnly(false);
      const p = new URLSearchParams(window.location.search);
      if (pathname === "/collection") {
        setCosmeticFilter(
          p.get("view") === "binders" ? null : readCosmeticCollectionFilter(p)
        );
        setPage(1);
      }
      if (p.get("view") === "binders") {
        setViewMode("panini");
        setSelectedLicense(p.get("binder"));
        setLinkedBinderName(p.get("name") ?? "");
        setCompletedOnly(p.get("completed") === "1");
      } else {
        setViewMode("grid");
        setSelectedLicense(null);
      }
    };
    sync();
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [readOnly, pathname]);
  function navigateBinder(binder?: { binderKey?: string; license: string }) {
    setRequestableOnly(false);
    setCosmeticFilter(null);
    setViewMode("panini");
    setSelectedLicense(binder ? (binder.binderKey ?? binder.license) : null);
    setLinkedBinderName(binder?.license ?? "");
    setSelecting(false);
    setSelection(new Set());
    if (!readOnly && !localPreview)
      window.history.pushState(null, "", binderHref(binder, completedOnly));
  }
  const [binderWishlist, setBinderWishlist] = useState<{
    busy?: boolean;
    message?: string;
    messageCount?: number;
    error?: boolean;
  }>({});
  const [albumSearchBeforeOpen, setAlbumSearchBeforeOpen] = useState("");
  const [paniniAlbumPage, setPaniniAlbumPage] = useState(1);
  const [paniniPage, setPaniniPage] = useState(1);
  const [paniniPageSize, setPaniniPageSize] = useState<number>(
    BINDER_CARD_PAGE_SIZES[0]
  );
  const [hideMissingCards, setHideMissingCards] = useState(false);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [selectedMissingCard, setSelectedMissingCard] = useState<Card | null>(
    null
  );
  const [paniniAlbums, setPaniniAlbums] = useState<PaniniAlbumPage>({
    items: [],
    total: 0
  });
  const [paniniCards, setPaniniCards] = useState<PaniniAlbumCardPage>({
    items: [],
    total: 0
  });
  const [paniniBusy, setPaniniBusy] = useState(false);
  const [paniniError, setPaniniError] = useState("");
  const [binderDuplicateSnapshot, setBinderDuplicateSnapshot] = useState<{
    key: string;
    result: BinderDuplicates;
  } | null>(null);
  const binderDuplicateCache = useRef<{
    key: string;
    cards: CollectedCard[];
    result: BinderDuplicates;
  } | null>(null);
  const [favoriteError, setFavoriteError] = useState("");
  const [paniniAlbumRefresh, setPaniniAlbumRefresh] = useState(0);
  const [favoriteLicenseBusy, setFavoriteLicenseBusy] = useState<string | null>(
    null
  );
  // Server pages: the evolved copy is shown before the next page read.
  const [pinned, setPinned] = useState<CollectedCard | null>(null);
  const activePages = pages && {
    ...pages,
    version: pages.version + cosmeticPageRevision
  };
  const pagesAdapter = activePages?.adapter;
  const binderDuplicateKey = JSON.stringify([
    activePages?.version,
    selectedLicense,
    query,
    category,
    rarity,
    sort
  ]);
  const currentBinderDuplicates =
    viewMode === "panini" &&
    duplicatesOnly &&
    binderDuplicateSnapshot?.key === binderDuplicateKey
      ? binderDuplicateSnapshot.result
      : null;
  const selectionScope = JSON.stringify([
    activePages?.version,
    selecting,
    viewMode,
    selectedLicense,
    query,
    category,
    rarity,
    shinyOnly,
    folder,
    auctionOnly,
    lockedOnly,
    unlockedOnly,
    duplicatesOnly,
    cosmeticFilter,
    sort
  ]);
  useEffect(() => {
    const lifetime = { active: true };
    selectionLifetime.current = lifetime;
    return () => {
      lifetime.active = false;
    };
  }, [selectionScope]);
  const selectAllBusy =
    selectionLoad?.scope === selectionScope && selectionLoad.busy;
  const selectAllError =
    selectionLoad?.scope === selectionScope ? selectionLoad.error : "";
  const bulkBusy =
    selectAllBusy || bulkLockBusy || bulkFolderBusy || bulkDiscardBusy;
  const remote = useCollectionPages(activePages, {
    preferred: pages?.adapter.visitor ? displayedCopies : undefined,
    filters: {
      query,
      category,
      rarity,
      shinyOnly,
      folder,
      auctionOnly,
      lockedOnly,
      unlockedOnly,
      duplicatesOnly,
      cosmetic: cosmeticFilter,
      sort
    },
    page,
    pageSize,
    loadGrid: viewMode === "grid",
    ownedCardIds:
      viewMode === "panini" && !duplicatesOnly
        ? paniniCards.items.map(card => card.id)
        : [],
    license: viewMode === "panini" ? selectedLicense : null
  });
  function viewCopy(card: CollectedCard, explicit = false) {
    setCustomizing(false);
    setCosmeticPreview(undefined);
    setSelectedId(card.instanceId);
    setPinned(card);
    const key = collectionGroupKey(card);
    if (visitor) {
      if (!explicit) return;
      remote?.rememberCopies([card as ServerCopy]);
    }
    const next = { ...displayedCopies };
    delete next[key];
    next[key] = card.instanceId;
    setDisplayedCopies(next);
    try {
      localStorage.setItem(displayStorageKey, JSON.stringify(next));
    } catch {}
  }
  const knownCopies = remote?.known;
  const serverPagesEnabled = !!remote;
  const seenCards = useMemo(() => {
    if (!knownCopies) return cards;
    if (!currentBinderDuplicates && !pinned) return [...knownCopies.values()];
    const known = new Map<string, CollectedCard>(knownCopies);
    for (const copy of currentBinderDuplicates?.copies ?? [])
      known.set(copy.instanceId, copy);
    if (pinned && !known.has(pinned.instanceId))
      known.set(pinned.instanceId, pinned);
    return [...known.values()];
  }, [knownCopies, pinned, cards, currentBinderDuplicates]);
  const selected = selectedId
    ? seenCards.find(c => c.instanceId === selectedId)
    : undefined;
  const groupCopies = useCollectionGroupCopies(
    activePages,
    pages && selected ? collectionGroupKey(selected) : null
  );
  const sourceCards = useMemo(() => {
    if (!serverPagesEnabled) return cards;
    if (!groupCopies.length) return seenCards;
    const byId = new Map(seenCards.map(card => [card.instanceId, card]));
    for (const copy of groupCopies) byId.set(copy.instanceId, copy);
    return [...byId.values()];
  }, [serverPagesEnabled, cards, seenCards, groupCopies]);
  const selectedMeta = selected ? presentation[selected.instanceId] : undefined;
  const folderPicker = selected && !customizing && !readOnly && onMoveCard && (
    <div className="yk-detail-folder">
      <label htmlFor="detail-card-folder" className="yk-section-title">
        {tc("folder")}
      </label>
      <select
        id="detail-card-folder"
        value={selected.folderId ?? ""}
        onChange={event =>
          void onMoveCard(selected.instanceId, event.target.value || null)
        }
      >
        <option value="">{tc("noFolder")}</option>
        {folders.map(item => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </select>
    </div>
  );
  const isChristmasEffectDisabled = (card: CollectedCard) =>
    cardCosmetics?.christmasDisabled?.includes(card.instanceId) ??
    card.christmasEffectDisabled ??
    false;
  const equippedCosmetics =
    selected &&
    normalizeCardCosmetics(cardCosmetics?.equipped[selected.instanceId]);
  const detailCosmetics = cosmeticPreview
    ? {
        animation:
          cosmeticPreview.animation === undefined
            ? equippedCosmetics?.animation
            : (cosmeticPreview.animation ?? undefined),
        filter:
          cosmeticPreview.filter === undefined
            ? equippedCosmetics?.filter
            : (cosmeticPreview.filter ?? undefined),
        finish:
          cosmeticPreview.finish === undefined
            ? equippedCosmetics?.finish
            : (cosmeticPreview.finish ?? undefined)
      }
    : equippedCosmetics;
  const showEditions = !localPreview && !adminRemoval && !renderCardControls;
  const detailEdition = useEditionCheck(
    showEditions && selected ? [selected] : []
  );
  const certified =
    showEditions &&
    selected &&
    (selected.mysteryEdition ||
      detailEdition.origins?.has(selected.instanceId));
  const previewArt =
    localPreview && selected ? (
      renderPreviewCard?.(selected)
    ) : certified && !customizing ? (
      <Suspense fallback={mysteryPlaceholder}>
        <LiveMysteryCard
          key={selected.instanceId}
          card={selected}
          art={{
            ...selectedMeta,
            cosmetics: readOnly
              ? selected.cosmetics
              : (detailCosmetics ?? undefined),
            christmasEffectDisabled: isChristmasEffectDisabled(selected),
            fallbackImage: selected.catalogueImage,
            christmasMotion: "full"
          }}
        />
      </Suspense>
    ) : null;
  const certificate =
    localPreview && selected ? (
      renderPreviewCertificate?.(selected)
    ) : certified ? (
      <Suspense fallback={null}>
        <LiveCertificate
          key={selected.instanceId}
          id={selected.instanceId}
          rarity={selected.rarity}
          compact={!readOnly}
        />
      </Suspense>
    ) : null;
  const filtered = useMemo(
    () =>
      filterCollection(
        remote ? [] : cards,
        {
          query,
          category,
          rarity,
          shinyOnly,
          folder,
          folders,
          auctionOnly,
          lockedOnly,
          unlockedOnly,
          duplicatesOnly,
          sort
        },
        instanceId => !!presentation[instanceId]?.frozen
      ).filter(card => {
        if (!cosmeticFilter) return true;
        if (cosmeticFilter.equippedOnly)
          return Object.values(
            cardCosmetics?.equipped[card.instanceId] ?? {}
          ).includes(cosmeticFilter.id);
        return canEquipCardCosmetic(
          cosmeticFilter.id,
          card.rarity,
          card.isEvolved
        );
      }),
    [
      auctionOnly,
      lockedOnly,
      unlockedOnly,
      duplicatesOnly,
      cosmeticFilter,
      cardCosmetics,
      cards,
      remote,
      category,
      folder,
      folders,
      presentation,
      query,
      rarity,
      shinyOnly,
      sort
    ]
  );
  // Server groups keep the whole group's first-owner history.
  const remoteGroups = useMemo(
    () =>
      remote?.page?.groups.map(group => {
        const base = groupCollection(group.copies, displayedCopies)[0];
        const chosen = pagesAdapter?.visitor
          ? knownCopies?.get(displayedCopies[group.key])
          : undefined;
        return {
          ...base,
          representative:
            chosen &&
            collectionGroupKey(chosen) === group.key &&
            (!shinyOnly || chosen.shiny || chosen.isEvolved)
              ? chosen
              : base.representative,
          isFirstOwner: group.firstOwner,
          firstLrCopy: group.firstLrCopy,
          copyCount: group.copyCount
        };
      }) ?? [],
    [remote?.page, displayedCopies, pagesAdapter, knownCopies, shinyOnly]
  );
  const groups = useMemo(
    () =>
      groupCollection(
        filtered,
        displayedCopies,
        renderCardControls ? tradePickerKey : collectionGroupKey
      ),
    [filtered, displayedCopies, renderCardControls]
  );
  // Reuse the trade badges' index and the already sorted groups before pagination.
  const shownGroups = useMemo(() => {
    if (serverPagesEnabled) return remoteGroups;
    if (!missingOnly || !recipientOwnedVariants) return groups;
    return groups.filter(
      group =>
        !recipientOwnedVariants.get(collectionGroupKey(group.representative))
    );
  }, [
    serverPagesEnabled,
    remoteGroups,
    groups,
    missingOnly,
    recipientOwnedVariants
  ]);
  const matchingGroups = remote
    ? (remote.page?.total ?? 0)
    : shownGroups.length;
  const ownedCopies = remote ? (remote.counts?.copies ?? 0) : cards.length;

  // Match the full sidebar with complete rows only when the default grid
  // would be shorter. Measure the card itself, independent of edition labels.
  useEffect(() => {
    const panel = sidebarRef.current;
    const grid = cardsGridRef.current;
    if (!panel) return;
    const stacked = window.matchMedia("(max-width: 760px)");
    const updateSize = (next: number) => {
      if (next === autoPageSize) return;
      if (manualPageSize === null) {
        // Keep the first visible card in the new page when the window changes size.
        setPage(
          current => 1 + Math.floor(((current - 1) * autoPageSize) / next)
        );
      }
      setAutoPageSize(next);
    };
    const measure = () => {
      panel.style.setProperty("--filter-height", panel.offsetHeight + "px");
      if (stacked.matches) {
        updateSize(DEFAULT_CARD_PAGE_SIZE);
        return;
      }
      const card = grid?.querySelector<HTMLElement>(".yk-collection-card");
      if (!grid || !card?.offsetHeight) return;
      const style = getComputedStyle(grid);
      const columns = style.gridTemplateColumns
        .split(" ")
        .filter(Boolean).length;
      const gap = parseFloat(style.rowGap) || 0;
      const rowHeight = card.offsetHeight + gap;
      const defaultRows = Math.ceil(DEFAULT_CARD_PAGE_SIZE / columns);
      if (defaultRows * rowHeight - gap >= panel.offsetHeight) {
        updateSize(DEFAULT_CARD_PAGE_SIZE);
        return;
      }
      // The collection RPC returns at most 60 groups per request.
      updateSize(
        Math.min(
          60,
          pageSizeForCollectionHeight(
            panel.offsetHeight + gap,
            rowHeight,
            columns
          )
        )
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(panel);
    if (grid) observer.observe(grid);
    stacked.addEventListener("change", measure);
    return () => {
      stacked.removeEventListener("change", measure);
      observer.disconnect();
    };
  }, [detailOnly, viewMode, autoPageSize, manualPageSize]);

  // A new server-side search must not briefly render the preceding result set.
  // For the client fallback, retain its previous behaviour: cards already
  // available remain visible while a refresh is in progress.
  const cardsLoading = remote
    ? remote.loading && !remote.page
    : loading && ownedCopies === 0;
  const paniniAlbumPageCount = Math.max(1, Math.ceil(paniniAlbums.total / 72));
  const activePaniniAlbumPage = Math.min(paniniAlbumPage, paniniAlbumPageCount);
  const binderCopies = duplicatesOnly
    ? currentBinderDuplicates?.copies
    : (remote?.ownedCopies ?? cards);
  const ownedCopiesByCardId = useMemo(() => {
    const owned = new Map<string, CollectedCard[]>();
    if (viewMode !== "panini" || !binderCopies) return owned;
    for (const card of binderCopies) {
      const copies = owned.get(card.id) ?? [];
      copies.push(card);
      owned.set(card.id, copies);
    }
    return owned;
  }, [binderCopies, viewMode]);
  const selectedLicenseOwned = remote
    ? remote.licenseCopies
    : selectedLicense
      ? cards.filter(card => {
          const specialCategory = [
            "ARTIST",
            "BRAINROT",
            "DISNEY CHANNEL",
            "FILM",
            "INTERNET PERSONALITY",
            "KDRAMA",
            "KPOP",
            "MEME",
            "VOCALOID",
            "WWE"
          ].includes(card.category.trim().toUpperCase());
          return specialCategory
            ? card.category.trim().toUpperCase() ===
                selectedLicense.toUpperCase()
            : card.anime?.trim() === selectedLicense;
        }).length
      : 0;
  const selectedAlbum = paniniAlbums.items.find(
    album => (album.binderKey ?? album.license) === selectedLicense
  );
  const selectedAlbumName =
    selectedAlbum?.license ??
    (selectedLicense && linkedBinderName ? linkedBinderName : undefined) ??
    (selectedLicense?.match(/^(series|source):/)
      ? tc("binder")
      : selectedLicense);
  const missingCardsLabel = hideMissingCards
    ? tc("showMissingCards")
    : tc("hideMissingCards");
  const albumOwned =
    selectedAlbum?.owned ?? paniniCards.binderOwned ?? selectedLicenseOwned;
  const albumTotal =
    selectedAlbum?.total ?? paniniCards.binderTotal ?? paniniCards.total;
  const prestige =
    viewMode === "panini" && paniniCards.prestige?.key === selectedLicense
      ? paniniCards.prestige
      : undefined;
  const prestigeStage = prestigeActive(prestige) ? prestige?.stage : undefined;
  const paniniPageCount = Math.max(
    1,
    Math.ceil(paniniCards.total / paniniPageSize)
  );
  const activePaniniPage = Math.min(paniniPage, paniniPageCount);

  useEffect(() => {
    if (viewMode !== "panini" || selectedLicense || !loadPaniniAlbums) return;
    let active = true;
    const timer = window.setTimeout(
      () => {
        setPaniniBusy(true);
        setPaniniError("");
        void loadPaniniAlbums({
          query,
          category,
          favoritesOnly,
          completedOnly,
          page: activePaniniAlbumPage,
          pageSize: 72
        })
          .then(
            result => {
              if (active) setPaniniAlbums(result);
            },
            error => {
              if (active)
                setPaniniError(
                  error instanceof Error
                    ? gameErrorKey(error)
                    : "collectionUi.couldntLoadBinders"
                );
            }
          )
          .finally(() => {
            if (active) setPaniniBusy(false);
          });
      },
      query.trim() ? 250 : 0
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    activePaniniAlbumPage,
    category,
    completedOnly,
    favoritesOnly,
    loadPaniniAlbums,
    paniniAlbumRefresh,
    query,
    selectedLicense,
    viewMode
  ]);

  const togglePaniniAlbumFavorite = async (
    license: string,
    favorite: boolean
  ) => {
    if (!onSetPaniniAlbumFavorite || favoriteLicenseBusy) return;
    setFavoriteLicenseBusy(license);
    setFavoriteError("");
    setPaniniAlbums(current => ({
      ...current,
      items: current.items.map(item =>
        (item.binderKey ?? item.license) === license
          ? { ...item, favorite }
          : item
      )
    }));
    try {
      await onSetPaniniAlbumFavorite(license, favorite);
      setPaniniAlbumPage(1);
      setPaniniAlbumRefresh(current => current + 1);
    } catch (error) {
      setPaniniAlbums(current => ({
        ...current,
        items: current.items.map(item =>
          (item.binderKey ?? item.license) === license
            ? { ...item, favorite: !favorite }
            : item
        )
      }));
      setFavoriteError(
        error instanceof Error
          ? gameErrorKey(error)
          : "collectionUi.couldntUpdateThisFavorite"
      );
    } finally {
      setFavoriteLicenseBusy(null);
    }
  };

  useEffect(() => {
    if (viewMode !== "panini" || !selectedLicense || !loadPaniniAlbumCards)
      return;
    let active = true;
    const timer = window.setTimeout(
      () => {
        setPaniniBusy(true);
        setPaniniError("");
        const options = {
          license: selectedLicense,
          query,
          category,
          rarity,
          ownedOnly: hideMissingCards,
          ...(requestableOnly ? { requestableOnly: true } : {}),
          page: activePaniniPage,
          pageSize: paniniPageSize,
          sort
        };
        const request = duplicatesOnly
          ? (async () => {
              const cached = binderDuplicateCache.current;
              const result =
                cached?.key === binderDuplicateKey &&
                (pagesAdapter || cached.cards === cards)
                  ? cached.result
                  : await loadBinderDuplicates(
                      (page, pageSize) =>
                        loadPaniniAlbumCards({
                          ...options,
                          ownedOnly: true,
                          page,
                          pageSize
                        }),
                      ids =>
                        pagesAdapter
                          ? pagesAdapter.ownedCopies(ids)
                          : Promise.resolve(
                              cards.filter(card => ids.includes(card.id))
                            ),
                      () => active,
                      pagesAdapter?.selection
                        ? () =>
                            pagesAdapter.selection!(
                              {
                                query,
                                category,
                                rarity,
                                shinyOnly: false,
                                folder: "",
                                auctionOnly: false,
                                lockedOnly: false,
                                duplicatesOnly: true,
                                sort
                              },
                              selectedLicense
                            )
                        : undefined
                    );
              if (!active) return result.page;
              binderDuplicateCache.current = {
                key: binderDuplicateKey,
                cards,
                result
              };
              setBinderDuplicateSnapshot({ key: binderDuplicateKey, result });
              return {
                ...result.page,
                items: result.page.items.slice(
                  (activePaniniPage - 1) * paniniPageSize,
                  activePaniniPage * paniniPageSize
                )
              };
            })()
          : loadPaniniAlbumCards(options);
        void request
          .then(
            result => {
              if (active) setPaniniCards(result);
            },
            error => {
              if (active)
                setPaniniError(
                  error instanceof Error
                    ? gameErrorKey(error)
                    : "collectionUi.couldntLoadThisBindersCards"
                );
            }
          )
          .finally(() => {
            if (active) setPaniniBusy(false);
          });
      },
      query.trim() ? 250 : 0
    );
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [
    pagesAdapter,
    binderDuplicateKey,
    cards,
    duplicatesOnly,
    activePaniniPage,
    category,
    requestableOnly,
    requestRevision,
    hideMissingCards,
    loadPaniniAlbumCards,
    paniniPageSize,
    query,
    rarity,
    sort,
    selectedLicense,
    viewMode
  ]);
  const pageCount = Math.max(1, Math.ceil(matchingGroups / pageSize));
  const activePage = Math.min(page, pageCount);
  const visibleGroups = remote
    ? shownGroups.slice(0, pageSize)
    : shownGroups.slice((activePage - 1) * pageSize, activePage * pageSize);
  const checkGrid = showEditions && viewMode === "grid" && !selecting;
  const gridEditions = useEditionCheck(
    checkGrid
      ? visibleGroups
          .map(g => g.representative)
          .filter(card => card.rarity === "LR" || card.rarity === "SSR")
      : []
  );
  const unlockHintRef = useRef<HTMLParagraphElement>(null);
  const unlocking = !!onUnlockCards && lockedOnly && viewMode === "grid";
  // Never carry hidden copies into an unlock after a filter change. Page changes keep the selection.
  const unlockScope =
    unlocking && selecting
      ? JSON.stringify([
          query,
          category,
          rarity,
          shinyOnly,
          folder,
          auctionOnly,
          duplicatesOnly,
          cosmeticFilter
        ])
      : null;
  const [previousUnlockScope, setPreviousUnlockScope] = useState(unlockScope);
  if (previousUnlockScope !== unlockScope) {
    setPreviousUnlockScope(unlockScope);
    if (selection.size) setSelection(new Set());
  }
  const eligibleCopies = unlocking ? unlockableCopies : selectableCopies;
  const unlockableCount = remote
    ? (remote.counts?.unlockable ?? 0)
    : unlockableCopies(cards, id => !!presentation[id]?.frozen).length;
  const selectedCards = useMemo(
    () =>
      unlocking
        ? unlockableCopies(
            sourceCards.filter(c => selection.has(c.instanceId)),
            id => !!presentation[id]?.frozen
          )
        : selectableCopies(
            sourceCards.filter(c => selection.has(c.instanceId)),
            id => !!presentation[id]?.frozen
          ),
    [sourceCards, selection, presentation, unlocking]
  );
  const selectedGroup = selected
    ? groupCollection(
        sourceCards.filter(
          card => collectionGroupKey(card) === collectionGroupKey(selected)
        )
      )[0]
    : undefined;
  const selectedGroupFrozen =
    selectedGroup?.cards.some(
      card => !!presentation[card.instanceId]?.frozen
    ) ?? false;
  const isFrozen = (instanceId: string, copy: CollectedCard) =>
    adminRemoval ? false : !!presentation[instanceId]?.frozen || !!copy.locked;
  const candidates = selectedGroup?.cards ?? [];
  const destruction = useEditionCheck(
    bulkDiscardConfirm
      ? selectedCards
      : discardConfirm
        ? candidates.filter(card => !isFrozen(card.instanceId, card))
        : []
  );
  const destructibleCards = consumableCopies(
    withEditionOrigins(candidates, destruction.origins),
    isFrozen
  ).slice(0, onDiscardMany ? undefined : 1);
  const discardCards = destructibleCards.slice(0, Math.max(0, discardQuantity));
  const reviewedCards = bulkDiscardConfirm
    ? withEditionOrigins(selectedCards, destruction.origins)
    : discardCards;
  const lostEditions = reviewedCards.filter(card => card.mysteryEdition);
  const discardKey = lostEditions
    .map(card => card.instanceId)
    .sort()
    .join(",");
  const discardBlocked =
    destruction.blocked || (!!discardKey && acceptedDiscard !== discardKey);
  const discardWarning = (
    <>
      <EditionCheckStatus check={destruction} />
      {!destruction.blocked && lostEditions.length > 0 && (
        <label className="mt-3 flex items-start gap-2 text-sm text-warning">
          <input
            type="checkbox"
            className="mt-1 shrink-0"
            checked={acceptedDiscard === discardKey}
            onChange={event =>
              setAcceptedDiscard(event.target.checked ? discardKey : "")
            }
          />
          <span>
            {tc("confirmEditionDestruction", { count: lostEditions.length })}
          </span>
        </label>
      )}
    </>
  );
  const discardValue = discardCards.reduce(
    (sum, card) =>
      sum +
      (presentation[card.instanceId]?.destructionValue ??
        DESTRUCTION_KARAS[card.rarity]),
    0
  );
  const canEvolve =
    !!selected &&
    (selected.rarity === "SSR" || selected.rarity === "LR") &&
    (selected.rarity === "LR" || !selected.shiny) &&
    !selected.isEvolved;
  const evolvableCards =
    selected && canEvolve
      ? consumableCopies(
          sourceCards.filter(
            c =>
              c.id === selected.id &&
              c.rarity === selected.rarity &&
              !!c.shiny === !!selected.shiny &&
              !c.isEvolved
          ),
          isFrozen
        )
      : [];
  const evolutionCards = orderEvolutionCopies(
    evolvableCards.filter(card => evolutionSelection.has(card.instanceId)),
    evolutionImageSourceId
  );
  const evolutionShiny = selected?.rarity === "LR" && !!selected.shiny;
  const shinyConsumed = evolutionCards.filter(card => card.shiny).length;
  const evolutionImageCards = evolutionCards.filter(
    card => card.customImageUrl
  );
  const evolutionImageSource = evolutionImageCards[0];
  const evolvableCopies = evolvableCards.length;
  const evolutionRequired = selected?.rarity === "LR" ? 3 : 5;
  const fusion = useEditionCheck(evolveConfirm ? evolutionCards : []);
  const fusionEditions = evolutionEditions(evolutionCards, fusion.origins);
  const inheritedEdition = fusionEditions[0]?.origin;
  const editionKey = fusionEditions.map(entry => entry.id).join(",");
  const requiresConsent =
    fusionEditions.length > 1 && acceptedEditions !== editionKey;
  const fusionBlocked =
    evolving ||
    evolutionCards.length !== evolutionRequired ||
    fusion.blocked ||
    requiresConsent;
  const selectedValue = useMemo(
    () =>
      selectedCards.length > 0
        ? selectedCards.reduce(
            (sum, card) =>
              sum +
              (presentation[card.instanceId]?.destructionValue ??
                DESTRUCTION_KARAS[card.rarity]),
            0
          )
        : undefined,
    [selectedCards, presentation]
  );
  function closeDetail() {
    setCustomizing(false);
    setCosmeticPreview(undefined);
    setSelectedId(null);
    setPinned(null);
    onDetailClose?.();
  }

  function backToCardDetails() {
    setCustomizing(false);
    setCosmeticPreview(undefined);
    requestAnimationFrame(() => {
      const button = customizeButtonRef.current;
      button?.closest("dialog")?.scrollTo(0, 0);
      button?.focus();
    });
  }

  function changeCosmeticFilter(filter: CosmeticCollectionFilter | null) {
    setCosmeticFilter(filter);
    setPage(1);
    window.history.pushState(
      null,
      "",
      filter ? cosmeticCollectionHref(filter) : "/collection"
    );
  }

  function viewEquippedCosmetic(id: string) {
    closeDetail();
    resetFilters();
    setViewMode("grid");
    changeCosmeticFilter({ id, equippedOnly: true });
  }
  async function selectAll() {
    if (bulkBusy) return;
    const request = ++selectionRequest.current;
    const lifetime = selectionLifetime.current;
    const active = () =>
      lifetime.active && selectionRequest.current === request;
    setSelectionLoad({ scope: selectionScope, busy: true });
    try {
      let all: CollectedCard[];
      if (viewMode === "panini") {
        if (!selectedLicense || !loadPaniniAlbumCards) return;
        const loadPage = (page: number, pageSize: number) =>
          loadPaniniAlbumCards({
            license: selectedLicense,
            query,
            category,
            rarity,
            ownedOnly: true,
            page,
            pageSize,
            sort
          });
        const loadCopies = (ids: string[]) =>
          activePages
            ? activePages.adapter.ownedCopies(ids)
            : Promise.resolve(cards.filter(card => ids.includes(card.id)));
        if (duplicatesOnly) {
          all = (
            currentBinderDuplicates ??
            (await loadBinderDuplicates(
              loadPage,
              loadCopies,
              active,
              pagesAdapter?.selection
                ? () =>
                    pagesAdapter.selection!(
                      {
                        query,
                        category,
                        rarity,
                        shinyOnly: false,
                        folder: "",
                        auctionOnly: false,
                        lockedOnly: false,
                        duplicatesOnly: true,
                        sort
                      },
                      selectedLicense
                    )
                : undefined
            ))
          ).copies;
        } else
          all =
            (await pagesAdapter?.selection?.(
              {
                query,
                category,
                rarity,
                shinyOnly: false,
                folder: "",
                auctionOnly: false,
                lockedOnly: false,
                sort
              },
              selectedLicense
            )) ?? (await loadBinderSelection(loadPage, loadCopies, active));
      } else {
        all = activePages
          ? await loadCollectionSelection(
              activePages.adapter,
              {
                query,
                category,
                rarity,
                shinyOnly,
                folder,
                auctionOnly,
                lockedOnly,
                unlockedOnly,
                duplicatesOnly,
                cosmetic: cosmeticFilter,
                sort
              },
              active
            )
          : filtered;
      }
      if (!active()) return;
      if (remote) remote.rememberCopies(all as ServerCopy[]);
      const eligible = unlocking
        ? unlockableCopies(all, id => !!presentation[id]?.frozen)
        : selectableCopies(all, id => !!presentation[id]?.frozen);
      setSelection(
        current =>
          new Set([...current, ...eligible.map(card => card.instanceId)])
      );
    } catch {
      if (active())
        setSelectionLoad({
          scope: selectionScope,
          busy: false,
          error: "collectionUi.couldntSelectAllCards"
        });
    } finally {
      if (active())
        setSelectionLoad(current => current && { ...current, busy: false });
    }
  }
  function toggleGroup(groupCards: CollectedCard[]) {
    setSelection(current => {
      const next = new Set(current);
      const eligible = eligibleCopies(
        groupCards,
        id => !!presentation[id]?.frozen
      );
      const all =
        eligible.length > 0 &&
        eligible.every(card => next.has(card.instanceId));
      for (const card of eligible) {
        if (all) next.delete(card.instanceId);
        else next.add(card.instanceId);
      }
      return next;
    });
  }
  function toggleEvolutionCard(instanceId: string) {
    setAcceptedEditions("");
    setEvolutionSelection(current => {
      const next = new Set(current);
      if (next.has(instanceId)) next.delete(instanceId);
      else if (next.size < evolutionRequired) next.add(instanceId);
      return next;
    });
  }
  async function evolveSelected() {
    if (!selected || !onEvolve || fusionBlocked) return;
    setEvolving(true);
    setEvolutionError("");
    try {
      const evolved = await onEvolve(
        evolutionCards.map(card => card.instanceId)
      );
      onCardsRemoved?.(evolutionCards.map(card => card.instanceId));
      setEvolveConfirm(false);
      viewCopy(evolved);
    } catch (error) {
      setEvolutionError(
        error instanceof Error
          ? gameErrorKey(error)
          : "collectionUi.couldntEvolveThisCard"
      );
    } finally {
      setEvolving(false);
    }
  }
  async function addFolder() {
    if (!onCreateFolder || !folderName.trim() || folderBusy) return;
    setFolderBusy(true);
    setFolderError("");
    try {
      await onCreateFolder(folderName.trim());
      setFolderName("");
      setShowFolderCreator(false);
    } catch (error) {
      setFolderError(
        error instanceof Error
          ? gameErrorKey(error)
          : "collectionUi.couldntCreateThisFolder"
      );
    } finally {
      setFolderBusy(false);
    }
  }
  async function auctionSelected() {
    if (!selected || !onCreateAuction || auctionBusy || selectedGroupFrozen)
      return;
    setAuctionBusy(true);
    setAuctionError("");
    try {
      await onCreateAuction(
        selected.instanceId,
        Number(auctionPrice),
        Number(auctionDuration)
      );
      setAuctionDone(true);
    } catch (error) {
      setAuctionError(
        error instanceof Error
          ? gameErrorKey(error)
          : "collectionUi.couldntCreateThisAuction"
      );
    } finally {
      setAuctionBusy(false);
    }
  }
  async function openAuction() {
    if (!selected || selectedGroupFrozen) return;
    setAuctionPrice("10");
    setAuctionError("");
    setAuctionDone(false);
    setAuctionSuggestion(null);
    setAuctionSuggestionBusy(true);
    setAuctionOpen(true);
    try {
      const discovery = localPreview
        ? { marketValue: null }
        : await loadCardDiscovery(selected.id);
      const value = discovery.marketValue;
      setAuctionSuggestion(
        value != null && Number.isFinite(value) && value > 0
          ? Math.round(value)
          : null
      );
    } catch {
      setAuctionSuggestion(null);
    } finally {
      setAuctionSuggestionBusy(false);
    }
  }
  function closeAuction() {
    if (auctionBusy) return;
    setAuctionOpen(false);
    setAuctionError("");
    setAuctionSuggestion(null);
    setAuctionSuggestionBusy(false);
    if (auctionDone) {
      setAuctionDone(false);
      closeDetail();
    }
  }
  async function saveCustomImage(imageUrl: string | null) {
    if (!selected || !onSetCustomImage || imageBusy) return;
    if (imageUrl && !pro) {
      setImageError("collectionUi.thisFeatureIsAvailableToProMembersOnly");
      return;
    }
    setImageBusy(true);
    setImageError("");
    try {
      await onSetCustomImage(selected.instanceId, imageUrl);
      setCustomImageUrl("");
    } catch (error) {
      setImageError(
        error instanceof Error
          ? gameErrorKey(error)
          : "collectionUi.couldntCustomizeThisImage"
      );
    } finally {
      setImageBusy(false);
    }
  }
  async function toggleSelectedLock() {
    if (!selected || !onSetLocked || lockBusy || selectedMeta?.frozen) return;
    setLockBusy(true);
    setLockError("");
    try {
      await onSetLocked(selected.instanceId, !selected.locked);
    } catch (error) {
      setLockError(
        error instanceof Error
          ? gameErrorKey(error)
          : "collectionUi.couldntChangeThisCardsLock"
      );
    } finally {
      setLockBusy(false);
    }
  }
  async function discardSelected() {
    if (
      !selected ||
      discardBlocked ||
      !discardCards.length ||
      discardBusy ||
      (!onDiscardMany && !onDiscard)
    )
      return;
    setDiscardBusy(true);
    setDiscardError("");
    try {
      if (onDiscardMany)
        await onDiscardMany(discardCards.map(card => card.instanceId));
      else if (discardCards.length === 1 && onDiscard)
        await onDiscard(discardCards[0].instanceId);
      onCardsRemoved?.(discardCards.map(card => card.instanceId));
      setDiscardConfirm(false);
      closeDetail();
    } catch (error) {
      setDiscardError(
        error instanceof Error
          ? gameErrorKey(error)
          : "collectionUi.couldntDestroyThisCard"
      );
    } finally {
      setDiscardBusy(false);
    }
  }
  async function discardSelection() {
    if (
      discardBlocked ||
      unlocking ||
      !onDiscardMany ||
      !selectedCards.length ||
      bulkBusy
    )
      return;
    setBulkDiscardBusy(true);
    setBulkDiscardError("");
    const ids = selectedCards.map(card => card.instanceId);
    try {
      await onDiscardMany(ids);
      setBulkDiscardConfirm(false);
      setSelection(new Set());
      setSelecting(false);
    } catch (error) {
      setBulkDiscardError(
        error instanceof Error
          ? gameErrorKey(error)
          : "collectionUi.couldntDestroyTheSelectedCards"
      );
    } finally {
      setBulkDiscardBusy(false);
    }
  }
  function confirmSelectionLock() {
    if (!selectedCards.length || bulkBusy) return;
    setUnlockError("");
    setLockDialog({
      action: unlocking ? "unlock" : "lock",
      cards: selectedCards
    });
  }
  async function applyLockChange() {
    if (!lockDialog?.cards.length || bulkBusy) return;
    const { action, cards: reviewed } = lockDialog;
    const ids = reviewed.map(card => card.instanceId);
    const count = ids.length;
    setBulkLockBusy(true);
    setBulkLockError("");
    setBulkFolderError("");
    setBulkDiscardError("");
    try {
      if (action === "lock") {
        if (!onLockCards) return;
        await onLockCards(ids);
      } else {
        if (!onUnlockCards) return;
        await onUnlockCards(ids);
      }
      setLockDialog(null);
      setLockNotice(
        tc(action === "lock" ? "copiesLocked" : "copiesUnlocked", { count })
      );
      setSelection(new Set());
      setSelecting(false);
      setBulkFolderTarget("");
      setPage(1);
      if (action !== "lock" && count === unlockableCount && lockedOnly)
        setLockedOnly(false);
    } catch (error) {
      if (action === "lock") {
        setLockDialog(null);
        setBulkLockError(
          error instanceof Error
            ? gameErrorKey(error)
            : "collectionUi.couldntLockSelectedCards"
        );
      } else
        setUnlockError(
          tc(
            error instanceof Error && error.message === "LOCK_SELECTION_CHANGED"
              ? "unlockChanged"
              : "unlockFailed"
          )
        );
    } finally {
      setBulkLockBusy(false);
    }
  }
  async function moveSelection() {
    if (
      unlocking ||
      !onMoveCards ||
      !selectedCards.length ||
      !bulkFolderTarget ||
      bulkBusy
    )
      return;
    setBulkFolderBusy(true);
    setBulkFolderError("");
    setBulkLockError("");
    try {
      await onMoveCards(
        selectedCards.map(card => card.instanceId),
        bulkFolderTarget === "unfiled" ? null : bulkFolderTarget
      );
      setSelection(new Set());
      setSelecting(false);
      setBulkFolderTarget("");
    } catch (error) {
      setBulkFolderError(
        error instanceof Error
          ? gameErrorKey(error)
          : "collectionUi.couldntMoveTheSelectedCards"
      );
    } finally {
      setBulkFolderBusy(false);
    }
  }
  const resetFilters = () => {
    setQuery("");
    setRarity([]);
    setCategory([]);
    setShinyOnly(false);
    setFolder("");
    setAuctionOnly(false);
    if (lockedOnly || unlockedOnly) setSelection(new Set());
    setLockedOnly(false);
    setUnlockedOnly(false);
    setRequestableOnly(false);
    setDuplicatesOnly(false);
    setMissingOnly(false);
    setPage(1);
    setPaniniAlbumPage(1);
    setPaniniPage(1);
  };
  // Count each local variant once instead of rescanning every copy for each sidebar item.
  const localCounts = useMemo(() => {
    if (serverPagesEnabled) return null;
    const rarities = new Map<Rarity, number>();
    const categories = new Map<string, number>();
    const seen = new Set<string>();
    for (const card of cards) {
      const key = collectionGroupKey(card);
      if (seen.has(key)) continue;
      seen.add(key);
      rarities.set(card.rarity, (rarities.get(card.rarity) ?? 0) + 1);
      categories.set(card.category, (categories.get(card.category) ?? 0) + 1);
    }
    return { rarities, categories };
  }, [cards, serverPagesEnabled]);
  const filters = (
    <>
      <button
        type="button"
        className="yk-filter-reset"
        disabled={
          !(
            query ||
            rarity.length ||
            category.length ||
            shinyOnly ||
            folder ||
            auctionOnly ||
            requestableOnly ||
            lockedOnly ||
            unlockedOnly ||
            missingOnly ||
            duplicatesOnly
          )
        }
        onClick={resetFilters}
      >
        <FilterResetIcon />
        {tc("resetFilters")}
      </button>
      <div className="yk-filter-search">
        <FilterSearchIcon />
        <label className="sr-only" htmlFor="collection-query">
          {tc("searchCollection")}
        </label>
        <input
          id="collection-query"
          type="search"
          value={query}
          onChange={event => {
            setQuery(event.target.value);
            setPage(1);
          }}
          placeholder={tc("search")}
        />
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={shinyOnly}
        className="yk-shiny-toggle"
        onClick={() => {
          setShinyOnly(current => !current);
          setPage(1);
        }}
      >
        <span>{tc("shinyEvolved")}</span>
        <i />
      </button>
      {recipientOwnedVariants && (
        <button
          type="button"
          role="switch"
          className="yk-shiny-toggle"
          aria-checked={missingOnly}
          onClick={() => {
            setMissingOnly(current => !current);
            setPage(1);
          }}
        >
          <span className="text-left [overflow-wrap:anywhere]">
            {recipientName
              ? tc("missingFor", { name: recipientName })
              : tc("missingOnly")}
          </span>
          <i className="shrink-0" />
        </button>
      )}
      {(viewMode !== "panini" || !!selectedLicense) && (
        <button
          type="button"
          role="switch"
          className="yk-shiny-toggle"
          aria-checked={duplicatesOnly}
          onClick={() => {
            setRequestableOnly(false);
            setDuplicatesOnly(current => !current);
            setSelection(new Set());
            setPaniniCards({ items: [], total: 0 });
            setPage(1);
            setPaniniPage(1);
          }}
        >
          <span>{tc("duplicatesOnly")}</span>
          <i />
        </button>
      )}
      <FilterSection
        title={tc("rarity")}
        count={rarity.length}
        sectionId="rarity"
      >
        <RarityChips
          selected={rarity}
          count={r =>
            remote
              ? (remote.counts?.rarities[r] ?? 0)
              : (localCounts?.rarities.get(r) ?? 0)
          }
          onToggle={r => {
            setRarity(current => toggleFilterValue(current, r));
            setPage(1);
            setPaniniPage(1);
          }}
        />
      </FilterSection>
      <FilterSection
        title={tc("category")}
        count={category.length}
        sectionId="category"
        defaultOpen
      >
        {(pagesAdapter?.visitor
          ? Object.keys(remote?.counts?.categories ?? {}).sort((a, b) =>
              a.localeCompare(b, "fr")
            )
          : categories
        ).map(item => (
          <button
            type="button"
            key={item}
            className="yk-filter-option"
            aria-pressed={category.includes(item)}
            onClick={() => {
              setCategory(current => toggleFilterValue(current, item));
              setPage(1);
              setPaniniAlbumPage(1);
              setPaniniPage(1);
            }}
          >
            <span className="yk-filter-check" />
            <span>{item}</span>
            <strong>
              {remote
                ? (remote.counts?.categories[item] ?? 0)
                : (localCounts?.categories.get(item) ?? 0)}
            </strong>
          </button>
        ))}
      </FilterSection>
      {!readOnly && (
        <FilterSection
          title={tc("status")}
          count={Number(auctionOnly) + Number(lockedOnly || unlockedOnly)}
          sectionId="status"
        >
          <button
            type="button"
            className="yk-filter-option yk-filter-option-icon"
            aria-pressed={auctionOnly}
            onClick={() => {
              setAuctionOnly(current => !current);
              setPage(1);
            }}
          >
            <span className="yk-filter-check" />
            <AuctionIcon />
            <span>{tc("inAuctions")}</span>
            <strong>
              {remote
                ? (remote.counts?.frozen ?? 0)
                : countGroups(
                    cards.filter(card => presentation[card.instanceId]?.frozen)
                  )}
            </strong>
          </button>
          <button
            type="button"
            className="yk-filter-option yk-filter-option-icon"
            aria-pressed={lockedOnly}
            onClick={() => {
              setUnlockedOnly(false);
              setLockedOnly(current => !current);
              setSelection(new Set());
              setPage(1);
            }}
          >
            <span className="yk-filter-check" />
            <ProtectedIcon />
            <span>{tc("lockedCards")}</span>
            <strong>
              {remote
                ? (remote.counts?.locked ?? 0)
                : countGroups(cards.filter(card => card.locked))}
            </strong>
          </button>
          {(!remote || remote.counts?.unlocked != null) && (
            <button
              type="button"
              className="yk-filter-option yk-filter-option-icon"
              aria-pressed={unlockedOnly}
              onClick={() => {
                setLockedOnly(false);
                setUnlockedOnly(current => !current);
                setSelection(new Set());
                setPage(1);
              }}
            >
              <span className="yk-filter-check" />
              <ProtectedIcon open />
              <span>{tc("unlockedCards")}</span>
              <strong>
                {remote
                  ? remote.counts?.unlocked
                  : countGroups(cards.filter(card => !card.locked))}
              </strong>
            </button>
          )}
          {onUnlockCards &&
            viewMode === "grid" &&
            unlockableCount > 0 &&
            !selecting && (
              <button
                type="button"
                className="yk-choose-unlock"
                disabled={bulkBusy}
                onClick={() => {
                  setLockedOnly(true);
                  setUnlockedOnly(false);
                  setAuctionOnly(false);
                  setSelection(new Set());
                  setSelecting(true);
                  setPage(1);
                  setFiltersOpen(false);
                  setBulkLockError("");
                  requestAnimationFrame(() =>
                    unlockHintRef.current?.scrollIntoView({ block: "start" })
                  );
                }}
              >
                <ProtectedIcon open /> {tc("chooseUnlock")}
              </button>
            )}
        </FilterSection>
      )}
      {!readOnly && (
        <FilterSection
          title={tc("folder")}
          count={folder ? 1 : 0}
          sectionId="folder"
        >
          <button
            type="button"
            className="yk-filter-option"
            aria-pressed={folder === "unfiled"}
            onClick={() => {
              setFolder(current => (current === "unfiled" ? "" : "unfiled"));
              setPage(1);
            }}
          >
            <span className="yk-filter-check" />
            <span>{tc("noFolder")}</span>
            <strong>
              {remote
                ? (remote.counts?.unfiled ?? 0)
                : countGroups(
                    cards.filter(
                      card =>
                        !card.folderId &&
                        !folders.some(f => f.cardIds?.includes(card.id))
                    )
                  )}
            </strong>
          </button>
          {folders.map(item => (
            <button
              type="button"
              key={item.id}
              className="yk-filter-option"
              aria-pressed={folder === item.id}
              onClick={() => {
                setFolder(current => (current === item.id ? "" : item.id));
                setPage(1);
              }}
            >
              <span className="yk-filter-check" />
              <span>{item.name}</span>
              <strong>
                {remote
                  ? (remote.counts?.folders[item.id] ?? 0)
                  : countGroups(
                      cards.filter(
                        card =>
                          card.folderId === item.id ||
                          item.cardIds?.includes(card.id)
                      )
                    )}
              </strong>
            </button>
          ))}
          {onCreateFolder && <LicenseFolderManager compact />}
          {onCreateFolder && (
            <button
              type="button"
              className="yk-folder-create-toggle"
              aria-expanded={showFolderCreator}
              onClick={() => {
                setShowFolderCreator(current => !current);
                setFolderError("");
              }}
            >
              {tc("newFolder")}
            </button>
          )}
          {onCreateFolder && showFolderCreator && (
            <div className="yk-folder-create">
              <input
                autoFocus
                value={folderName}
                maxLength={40}
                onChange={event => setFolderName(event.target.value)}
                onKeyDown={event => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    void addFolder();
                  }
                  if (event.key === "Escape") {
                    setShowFolderCreator(false);
                    setFolderName("");
                  }
                }}
                placeholder={tc("newFolderLabel")}
                aria-label={tc("newFolderName")}
              />
              <Button
                variant="secondary"
                disabled={folderBusy || !folderName.trim()}
                onClick={() => void addFolder()}
              >
                {folderBusy ? tc("creating") : tc("create")}
              </Button>
            </div>
          )}
          {onDeleteFolder && folder && folder !== "unfiled" && (
            <button
              type="button"
              className="yk-folder-delete"
              onClick={() => {
                setFolderDeleteFailed(false);
                setRemovingFolder(
                  folders.find(item => item.id === folder) ?? null
                );
              }}
            >
              {tc("deleteThisFolder")}
            </button>
          )}
          {folderError && (
            <p role="alert" className="text-xs text-danger">
              {tError(gameErrorKey(folderError))}
            </p>
          )}
        </FilterSection>
      )}
    </>
  );
  const collectionTabs = (
    <nav className="yk-collection-tabs" aria-label={td("views")}>
      <button
        type="button"
        aria-pressed={viewMode !== "panini"}
        onClick={() => {
          setRequestableOnly(false);
          setViewMode("grid");
          setSelectedLicense(null);
          setCosmeticFilter(null);
          setSelecting(false);
          setSelection(new Set());
          if (!readOnly && !localPreview)
            window.history.pushState(null, "", "/collection");
        }}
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
          <rect x="4" y="5" width="12" height="16" rx="2" />
          <path d="m9 3 10 1 1 14" />
        </svg>
        {td("cardsTab")}
      </button>
      <button
        type="button"
        className="yk-panini-mode"
        aria-pressed={viewMode === "panini"}
        onClick={() => {
          setBinderWishlist({});
          navigateBinder();
        }}
      >
        {" "}
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v17H6.5A2.5 2.5 0 0 0 4 22V5.5Z" />
          <path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H13v17h4.5A2.5 2.5 0 0 1 20 22V5.5Z" />
        </svg>
        {td("bindersTab")}
      </button>
    </nav>
  );
  const filteredCosmeticName =
    cosmeticFilter &&
    (() => {
      const name = tCosmetic(`items.${cosmeticNameId(cosmeticFilter.id)}`);
      const rarity = cosmeticLabelRarity(cosmeticFilter.id);
      return rarity ? tCosmetic("cosmeticWithRarity", { name, rarity }) : name;
    })();
  const toolbar = (
    <div className="yk-collection-toolbar">
      <button
        type="button"
        className="yk-mobile-filter-trigger"
        aria-expanded={filtersOpen}
        aria-controls="collection-filters"
        onClick={() => setFiltersOpen(open => !open)}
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
        {tc("filters")}
        {query ||
        rarity.length ||
        category.length ||
        shinyOnly ||
        folder ||
        auctionOnly ||
        requestableOnly ||
        lockedOnly ||
        unlockedOnly ||
        duplicatesOnly ? (
          <span>•</span>
        ) : null}
      </button>
      <div className="yk-collection-toolbar-actions">
        {!readOnly && <MyCardShares />}
        <label className="yk-sort-control">
          <span>{tc("sortBy")}</span>
          <strong aria-hidden="true">{tc("sortLabel", { sort })}</strong>
          <svg
            aria-hidden="true"
            width="13"
            height="13"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="m7 10 5 5 5-5" />
          </svg>
          <select
            aria-label={tc("sortCollection")}
            value={sort}
            onChange={e => {
              if (isCollectionSort(e.target.value)) {
                setSort(e.target.value);
                setPage(1);
                setPaniniPage(1);
              }
            }}
          >
            {COLLECTION_SORTS.map(option => (
              <option key={option.value} value={option.value}>
                {tc("sortLabel", { sort: option.value })}
              </option>
            ))}
          </select>
        </label>
        {!readOnly && (
          <SelectionModeButton
            active={selecting}
            disabled={bulkBusy}
            onClick={() => {
              setBulkLockError("");
              setRequestableOnly(false);
              setSelecting(!selecting);
              setSelection(new Set());
            }}
          />
        )}
      </div>
      {!renderCardControls && collectionTabs}
    </div>
  );
  const detailUtilityActions = selected && (
    <div className="yk-detail-utility-actions">
      {!readOnly && onSetLocked && (
        <button
          type="button"
          className="yk-detail-lock-toggle yk-button"
          aria-label={selected.locked ? tc("unlockCard") : tc("lockCard")}
          aria-pressed={!!selected.locked}
          title={
            selected.locked
              ? tc("lockedCantBeDestroyedOrTraded")
              : tc("lockThisCard")
          }
          disabled={lockBusy || !!selectedMeta?.frozen}
          onClick={() => void toggleSelectedLock()}
        >
          <ProtectedIcon size={17} />
        </button>
      )}
      {localPreview && !previewAction ? (
        <p
          className="text-xs text-ink-3"
          title={tc("sharingAndReportingAreUnavailableInThisLocal")}
        >
          {tc("localDemo")}
        </p>
      ) : (
        <>
          {!readOnly && (
            <CardShareButton
              onPreview={previewAction}
              key={selected.instanceId}
              instanceId={selected.instanceId}
              name={selected.name}
              iconOnly
            />
          )}
          <CardReportButton
            onPreview={previewAction}
            cardId={selected.id}
            cardName={selected.name}
            iconOnly
          />
        </>
      )}
    </div>
  );
  return (
    <section
      aria-label={detailOnly ? tc("cardDetails") : tc("cardCollection")}
      className={
        detailOnly ? undefined : `yk-collection ${selecting ? "pb-28" : ""}`
      }
    >
      {!detailOnly && (
        <>
          {pageHeading && (
            <header className="yk-market-heading">
              {pageHeading}
              {toolbar}
            </header>
          )}

          <div className="yk-collection-layout">
            <aside
              id="collection-filters"
              ref={sidebarRef}
              className={`yk-collection-sidebar ${filtersOpen ? "yk-sidebar-open" : ""}`}
              aria-label={tc("collectionFilters")}
            >
              <div className="yk-sidebar-mobile-head">
                <strong>{tc("filters")}</strong>
                <button
                  type="button"
                  aria-label={tc("closeFilters")}
                  onClick={() => {
                    setFiltersOpen(false);
                    const layout = sidebarRef.current?.parentElement;
                    if (layout && layout.getBoundingClientRect().top < 0) {
                      layout.scrollIntoView({ block: "start" });
                    }
                  }}
                >
                  ×
                </button>
              </div>
              {filters}
            </aside>
            <div className="yk-collection-main">
              {!pageHeading && toolbar}
              {cosmeticFilter && viewMode === "grid" && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-panel border border-veil bg-surface p-3">
                  <p
                    role="status"
                    className="min-w-0 wrap-anywhere text-sm font-semibold"
                  >
                    {tCosmetic(
                      cosmeticFilter.equippedOnly
                        ? "equippedCollectionFilter"
                        : "compatibleCollectionFilter",
                      { name: filteredCosmeticName ?? "" }
                    )}
                  </p>
                  <Button
                    variant="secondary"
                    onClick={() => changeCosmeticFilter(null)}
                  >
                    {tCosmetic("clearCosmeticFilter")}
                  </Button>
                </div>
              )}
              {viewMode === "panini" ? (
                <section
                  className="yk-panini"
                  aria-label={tc("licenseBinders")}
                >
                  {selectedLicense ? (
                    <>
                      <div className="yk-panini-album-head">
                        <div className="yk-panini-identity">
                          <button
                            type="button"
                            className="yk-panini-back"
                            onClick={() => {
                              navigateBinder();
                              setBinderWishlist({});
                              setQuery(albumSearchBeforeOpen);
                              setPaniniPage(1);
                            }}
                          >
                            {tc("allBinders")}
                          </button>

                          <div className="yk-panini-title">
                            <h2>{formatLicenseName(selectedAlbumName)}</h2>
                            <p>
                              {format.number(albumOwned)} /{" "}
                              {format.number(albumTotal)}{" "}
                              {tc("countPluralOneCardOtherCards", {
                                count: albumTotal
                              })}
                            </p>
                          </div>
                        </div>
                        {!readOnly && (
                          <div className="yk-panini-navigation">
                            <button
                              type="button"
                              className="yk-button yk-button-secondary"
                              disabled={binderWishlist.busy || prestigePreview}
                              onClick={async () => {
                                setBinderWishlist({ busy: true });
                                try {
                                  const added =
                                    await addBinderToWishlist(selectedLicense);
                                  setBinderWishlist({
                                    message: added
                                      ? "collectionUi.wishlistAdded"
                                      : "collectionUi.everyMissingCardIsAlreadyInYourWishlist",
                                    messageCount: added
                                  });
                                } catch (error) {
                                  setBinderWishlist({
                                    error: true,
                                    message:
                                      error instanceof Error
                                        ? error.message
                                        : "collectionUi.couldntUpdateYourWishlist"
                                  });
                                }
                              }}
                            >
                              <svg
                                aria-hidden="true"
                                width="17"
                                height="17"
                                viewBox="0 0 24 24"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinejoin="round"
                              >
                                <path d="M20.5 5.5a5.3 5.3 0 0 0-7.5 0L12 6.6l-1-1.1a5.3 5.3 0 0 0-7.5 7.6L12 21l8.5-7.9a5.3 5.3 0 0 0 0-7.6Z" />
                              </svg>
                              {binderWishlist.busy
                                ? tc("adding")
                                : tc("addMissingCardsToWishlist")}
                            </button>
                            {prestigePreview && (
                              <>
                                <Button
                                  variant="primary"
                                  onClick={() => setPreviewRequest(true)}
                                >
                                  {tError("marketRequests.create")}
                                </Button>
                                <Modal
                                  open={previewRequest}
                                  title={tError("marketRequests.create")}
                                  onClose={() => setPreviewRequest(false)}
                                >
                                  <p>{tc("noRequestable")}</p>
                                </Modal>
                              </>
                            )}
                            {!previewOnly && (
                              <CreateRequest
                                onChange={refreshRequestable}
                                key={selectedLicense}
                                initialBinder={{
                                  binderKey: selectedLicense,
                                  license: formatLicenseName(selectedAlbumName)
                                }}
                              />
                            )}
                          </div>
                        )}
                      </div>
                      <div className="yk-panini-controls">
                        <div className="yk-panini-card-filters">
                          <label className="yk-panini-search">
                            <span className="sr-only">
                              {tc("searchCardsInThisLicense")}
                            </span>
                            <svg
                              aria-hidden="true"
                              width="16"
                              height="16"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                            >
                              <circle cx="11" cy="11" r="7" />
                              <path d="m20 20-4-4" />
                            </svg>
                            <input
                              type="search"
                              value={query}
                              onChange={event => {
                                setQuery(event.target.value);
                                setPaniniPage(1);
                              }}
                              placeholder={tc("search")}
                            />
                          </label>
                          <button
                            type="button"
                            className="yk-panini-owned-toggle"
                            title={missingCardsLabel}
                            aria-pressed={hideMissingCards}
                            onClick={() => {
                              setRequestableOnly(false);
                              setHideMissingCards(current => !current);
                              setPaniniPage(1);
                            }}
                          >
                            <svg
                              aria-hidden="true"
                              width="17"
                              height="17"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
                              <circle cx="12" cy="12" r="3" />
                              {!hideMissingCards && <path d="M3 3l18 18" />}
                            </svg>
                            <span>{missingCardsLabel}</span>
                          </button>
                          {!readOnly &&
                            (!previewOnly || prestigePreview) &&
                            !selecting && (
                              <button
                                type="button"
                                className="yk-panini-owned-toggle yk-panini-requestable"
                                title={tc("requestableHint")}
                                aria-pressed={requestableOnly}
                                onClick={() => {
                                  setHideMissingCards(false);
                                  setDuplicatesOnly(false);
                                  setRequestableOnly(current => !current);
                                  setPaniniPage(1);
                                }}
                              >
                                <svg
                                  aria-hidden="true"
                                  width="17"
                                  height="17"
                                  viewBox="0 0 24 24"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="1.8"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <path d="M8 5H5v16h14V5h-3M8 11h8m-8 4h5" />
                                  <rect
                                    x="8"
                                    y="2"
                                    width="8"
                                    height="5"
                                    rx="1"
                                  />
                                </svg>
                                {tc("requestableOnly")}
                              </button>
                            )}
                        </div>
                        {!readOnly && prestigePreview && (
                          <>
                            <Button variant="secondary" disabled>
                              {tError("collectionCovers.button")}
                            </Button>
                            <Button
                              variant="secondary"
                              className="yk-license-folder-create"
                              disabled
                            >
                              <span aria-hidden="true">＋</span>
                              {tf("create")}
                            </Button>
                          </>
                        )}
                        {!readOnly && !previewOnly && (
                          <CollectionCoverEditor
                            targetKey={selectedLicense}
                            name={formatLicenseName(selectedAlbumName)}
                            onSaved={() => setPaniniAlbumRefresh(n => n + 1)}
                          />
                        )}
                        {!readOnly && !previewOnly && (
                          <LicenseFolderManager
                            key={selectedLicense}
                            binderKey={selectedLicense}
                            binderName={selectedAlbumName ?? ""}
                          />
                        )}
                      </div>
                      {prestige &&
                        loadPaniniAlbumCards &&
                        !readOnly &&
                        (!previewOnly || previewPrestige) &&
                        !selecting &&
                        !requestableOnly && (
                          <BinderPrestigePanel
                            key={prestige.key}
                            binderName={formatLicenseName(selectedAlbumName)}
                            state={prestige}
                            firstCardName={
                              paniniCards.items.find(
                                card => card.id === prestige.first
                              )?.name
                            }
                            loadCards={loadPaniniAlbumCards}
                            onAdvance={previewPrestige}
                            previewBoard={previewBoard}
                            onSetMasterCard={previewMasterCard}
                            refresh={() => {
                              binderDuplicateCache.current = null;
                              setRequestRevision(n => n + 1);
                            }}
                            onUpdate={next => {
                              binderDuplicateCache.current = null;
                              setPaniniCards(current =>
                                current.prestige?.key === next.key
                                  ? { ...current, prestige: next }
                                  : current
                              );
                              setPaniniAlbumRefresh(n => n + 1);
                            }}
                          />
                        )}
                      {binderWishlist.message && (
                        <p
                          role={binderWishlist.error ? "alert" : "status"}
                          className={`mb-4 text-sm ${binderWishlist.error ? "text-danger" : "text-ink-2"}`}
                        >
                          {binderWishlist.error
                            ? tError(gameErrorKey(binderWishlist.message))
                            : tError(binderWishlist.message, {
                                count: binderWishlist.messageCount ?? 0
                              })}
                        </p>
                      )}
                      {paniniError && (
                        <div className="yk-panini-empty" role="alert">
                          <strong>{tc("couldntLoad")}</strong>
                          <p>{tError(gameErrorKey(paniniError))}</p>
                        </div>
                      )}
                      {paniniBusy && (
                        <div className="yk-panini-empty" role="status">
                          <strong>{tc("loadingBinder")}</strong>
                        </div>
                      )}
                      {requestableOnly &&
                        !paniniBusy &&
                        !paniniError &&
                        paniniCards.total > 0 && (
                          <p role="status" className="mb-4 text-sm text-ink-2">
                            {tc("requestableCount", {
                              count: paniniCards.total
                            })}
                          </p>
                        )}
                      {!paniniBusy &&
                        !paniniError &&
                        paniniCards.total === 0 && (
                          <div className="yk-panini-empty">
                            <strong>{tc("noCardsFound")}</strong>
                            <p>
                              {requestableOnly
                                ? tc("noRequestable")
                                : tc("tryAnotherCharacterName")}
                            </p>
                          </div>
                        )}
                      <ul
                        id="binder-cards-list"
                        tabIndex={0}
                        className="yk-panini-slots"
                        aria-label={tc("cardsFrom", {
                          license: formatLicenseName(selectedAlbumName)
                        })}
                      >
                        {paniniCards.items.flatMap((card, index) => {
                          const copies = ownedCopiesByCardId.get(card.id) ?? [];
                          const owned = copies[0];
                          const eligible = selectableCopies(
                            copies,
                            id => !!presentation[id]?.frozen
                          );
                          const checked =
                            eligible.length > 0 &&
                            eligible.every(copy =>
                              selection.has(copy.instanceId)
                            );
                          const partial =
                            !checked &&
                            eligible.some(copy =>
                              selection.has(copy.instanceId)
                            );
                          const lockedCount = copies.filter(
                            copy => copy.locked
                          ).length;
                          const lockLabel = tc("binderLockState", {
                            locked: lockedCount,
                            total: copies.length
                          });
                          const slot = (
                            <li
                              key={card.id}
                              data-unlock-stage={
                                prestige && owned
                                  ? prestige.first === card.id
                                    ? 1
                                    : owned.rarity === "LR"
                                      ? 2
                                      : 3
                                  : undefined
                              }
                            >
                              {owned ? (
                                <button
                                  type="button"
                                  className={`yk-panini-owned ${selecting && (checked || partial) ? "yk-selected-card" : ""}`}
                                  disabled={
                                    selecting &&
                                    (bulkBusy || eligible.length === 0)
                                  }
                                  onClick={() =>
                                    selecting
                                      ? toggleGroup(copies)
                                      : viewCopy(owned)
                                  }
                                  aria-pressed={selecting ? checked : undefined}
                                  aria-haspopup={
                                    selecting ? undefined : "dialog"
                                  }
                                  aria-label={tc("groupAria", {
                                    action: selecting ? "select" : "view",
                                    name: owned.name,
                                    rarity: owned.rarity,
                                    count: copies.length
                                  })}
                                >
                                  <CardShell interactive={false}>
                                    <YokaiCard
                                      {...owned}
                                      masterCard={masterCardFor(
                                        prestige,
                                        owned.id
                                      )}
                                      prestigeStage={prestigeStage}
                                      prestige={
                                        hasPrestige(
                                          prestige,
                                          owned.id,
                                          owned.rarity
                                        ) || owned.prestige
                                      }
                                      christmasEffectDisabled={isChristmasEffectDisabled(
                                        owned
                                      )}
                                      image={owned.image}
                                      {...presentation[owned.instanceId]}
                                      imageSizes={COLLECTION_CARD_IMAGE_SIZES}
                                    />
                                  </CardShell>
                                  {selecting && eligible.length > 0 && (
                                    <span
                                      aria-hidden="true"
                                      className={`yk-selection-check ${checked || partial ? "yk-checked" : ""}`}
                                    >
                                      {checked ? "✓" : partial ? "−" : ""}
                                    </span>
                                  )}
                                  {lockedCount > 0 && (
                                    <span
                                      className="yk-binder-lock-state"
                                      aria-label={lockLabel}
                                      title={lockLabel}
                                    >
                                      <ProtectedIcon size={16} />
                                      {copies.length > 1 && (
                                        <span>
                                          {lockedCount}/{copies.length}
                                        </span>
                                      )}
                                    </span>
                                  )}
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="yk-panini-missing"
                                  onClick={() => setSelectedMissingCard(card)}
                                  aria-label={tc("cardNotOwned", {
                                    name: card.name
                                  })}
                                  aria-haspopup="dialog"
                                >
                                  <CardShell interactive={false}>
                                    <YokaiCard
                                      {...card}
                                      animated={false}
                                      className="yk-panini-missing-card"
                                      imageSizes={COLLECTION_CARD_IMAGE_SIZES}
                                    />
                                  </CardShell>
                                </button>
                              )}
                            </li>
                          );
                          const startsEventCards =
                            card.countsForCompletion === false &&
                            paniniCards.items[index - 1]
                              ?.countsForCompletion !== false;
                          if (!startsEventCards) return slot;
                          return [
                            <li
                              key={`event-divider-${card.id}`}
                              className="yk-panini-event-divider"
                            >
                              <h3>{tc("binderEventCards")}</h3>
                              <p>{tc("binderEventCardsHelp")}</p>
                            </li>,
                            slot
                          ];
                        })}
                      </ul>
                      {paniniCards.total > 0 && (
                        <CardPagination
                          page={activePaniniPage}
                          total={paniniCards.total}
                          pageSize={paniniPageSize}
                          onPageChange={setPaniniPage}
                          scrollTargetId="binder-cards-list"
                        >
                          <label>
                            {tc("cardsPerPage")}
                            <select
                              value={paniniPageSize}
                              onChange={event => {
                                setPaniniPageSize(Number(event.target.value));
                                setPaniniPage(1);
                              }}
                            >
                              {BINDER_CARD_PAGE_SIZES.map(size => (
                                <option key={size} value={size}>
                                  {size}
                                </option>
                              ))}
                            </select>
                          </label>
                        </CardPagination>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="yk-panini-heading">
                        <div>
                          <p className="yk-section-title">{tc("binder")}</p>
                          <h2>{tc("myLicenseBinders")}</h2>
                          {!readOnly && (
                            <p className="yk-binder-subtitle">
                              {td("popularityOrder")}
                            </p>
                          )}
                        </div>
                        <p>
                          {format.number(paniniAlbums.total)}{" "}
                          {paniniAlbums.total === 1
                            ? tc("countPluralOneLicenseOtherLicenses", {
                                count: paniniAlbums.total
                              })
                            : tc("countPluralOneLicenseOtherLicenses", {
                                count: paniniAlbums.total
                              })}{" "}
                          {tc("shown")}
                        </p>
                      </div>
                      <div className="yk-panini-album-filters">
                        <label className="yk-panini-search">
                          <span className="sr-only">
                            {tc("searchLicenses")}
                          </span>
                          <svg
                            aria-hidden="true"
                            width="16"
                            height="16"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                          >
                            <circle cx="11" cy="11" r="7" />
                            <path d="m20 20-4-4" />
                          </svg>
                          <input
                            type="search"
                            value={query}
                            onChange={event => {
                              setQuery(event.target.value);
                              setPaniniAlbumPage(1);
                            }}
                            placeholder={tc("searchLicensesLabel")}
                          />
                        </label>
                        {onSetPaniniAlbumFavorite && (
                          <button
                            type="button"
                            className="yk-panini-owned-toggle"
                            aria-pressed={favoritesOnly}
                            onClick={() => {
                              setFavoritesOnly(current => !current);
                              setPaniniAlbumPage(1);
                            }}
                          >
                            <span aria-hidden="true">
                              {favoritesOnly ? "✓" : "○"}
                            </span>
                            {tc("favoritesOnly")}
                          </button>
                        )}
                        {!readOnly && loadPaniniAlbums && (
                          <button
                            type="button"
                            className="yk-panini-owned-toggle"
                            aria-pressed={completedOnly}
                            onClick={() => {
                              const next = !completedOnly;
                              setCompletedOnly(next);
                              setPaniniAlbumPage(1);
                              if (!localPreview)
                                window.history.replaceState(
                                  null,
                                  "",
                                  binderHref(undefined, next)
                                );
                            }}
                          >
                            <span aria-hidden="true">
                              {completedOnly ? "✓" : "○"}
                            </span>
                            {tc("completedBindersOnly")}
                          </button>
                        )}
                      </div>
                      {paniniError && (
                        <div className="yk-panini-empty" role="alert">
                          <strong>{tc("couldntLoad")}</strong>
                          <p>{tError(gameErrorKey(paniniError))}</p>
                        </div>
                      )}
                      {paniniBusy && (
                        <div className="yk-panini-empty" role="status">
                          <strong>{tc("loadingBinders")}</strong>
                        </div>
                      )}
                      {!readOnly &&
                        !!paniniAlbums.favoriteConflicts?.length && (
                          <BinderFavoriteReview
                            conflicts={paniniAlbums.favoriteConflicts}
                            resolve={async (license, keys) => {
                              if (onResolveBinderFavorite)
                                await onResolveBinderFavorite(license, keys);
                              else
                                await (
                                  await import("@/lib/data/binders")
                                ).resolveBinderFavorite(license, keys);
                              setPaniniAlbums(current => ({
                                ...current,
                                favoriteConflicts:
                                  current.favoriteConflicts?.filter(
                                    conflict => conflict.license !== license
                                  )
                              }));
                              setPaniniAlbumPage(1);
                              setPaniniAlbumRefresh(current => current + 1);
                            }}
                          />
                        )}
                      {favoriteError && (
                        <div className="yk-panini-favorite-error" role="alert">
                          {tError(gameErrorKey(favoriteError))}
                        </div>
                      )}
                      {!paniniBusy &&
                      !paniniError &&
                      paniniAlbums.total === 0 ? (
                        <div className="yk-panini-empty">
                          <strong>
                            {tc(
                              completedOnly
                                ? "noCompletedBindersFound"
                                : "noLicensesFound"
                            )}
                          </strong>
                          {(!completedOnly || query.trim()) && (
                            <p>{tc("tryAnotherNameInTheSearchBar")}</p>
                          )}
                        </div>
                      ) : !paniniBusy && !paniniError ? (
                        <ul
                          id="binder-albums-list"
                          tabIndex={0}
                          className="yk-panini-grid"
                        >
                          {paniniAlbums.items.map(item => (
                            <BinderAlbumTile
                              key={item.binderKey ?? item.license}
                              item={item}
                              image={binderCover(item, cards)}
                              onOpen={() => {
                                setAlbumSearchBeforeOpen(query);
                                setBinderWishlist({});
                                navigateBinder(item);
                                setQuery("");
                                setPaniniPage(1);
                              }}
                              favoriteBusy={favoriteLicenseBusy !== null}
                              onFavorite={
                                onSetPaniniAlbumFavorite
                                  ? () => {
                                      void togglePaniniAlbumFavorite(
                                        item.binderKey ?? item.license,
                                        !item.favorite
                                      );
                                    }
                                  : undefined
                              }
                            />
                          ))}
                        </ul>
                      ) : null}
                      {paniniAlbums.total > 0 && (
                        <CardPagination
                          page={activePaniniAlbumPage}
                          total={paniniAlbums.total}
                          pageSize={72}
                          onPageChange={setPaniniAlbumPage}
                          scrollTargetId="binder-albums-list"
                          albums
                        >
                          <span className="yk-collection-page-size">
                            {tc("text72BindersPerPage")}
                          </span>
                        </CardPagination>
                      )}
                    </>
                  )}
                </section>
              ) : (remote ? remote.error : loadError) &&
                (readOnly || ownedCopies === 0 || cosmeticFilter) ? (
                <div
                  role="alert"
                  className="rounded-panel border border-danger/40 px-6 py-12 text-center"
                >
                  <p className="font-display text-xl">
                    {tc("yourCardsCouldntLoad")}
                  </p>
                  <p className="mt-3 text-sm text-ink-2">
                    {tError(gameErrorKey(remote?.error || loadError))}
                  </p>
                  {onRetryLoad && (
                    <Button
                      className="mt-6"
                      variant="secondary"
                      onClick={onRetryLoad}
                    >
                      {tc("tryAgain")}
                    </Button>
                  )}
                </div>
              ) : cardsLoading ? (
                <CollectionLoading />
              ) : matchingGroups === 0 ? (
                <div className="rounded-panel border border-dashed border-veil-strong px-6 py-16 text-center">
                  <p className="font-display text-xl">
                    {cosmeticFilter
                      ? tCosmetic(
                          cosmeticFilter.equippedOnly
                            ? "noEquippedCards"
                            : "noCompatibleCards"
                        )
                      : ownedCopies === 0
                        ? tc("yourCollectionIsEmptyOpenYourFirstPack")
                        : tc("noCardsMatchTheseFilters")}
                  </p>
                  {cosmeticFilter ? null : ownedCopies === 0 ? (
                    <Link
                      href="/boosters"
                      className="yk-button yk-button-primary mt-6"
                    >
                      {tc("openMyFirstPack")}
                    </Link>
                  ) : (
                    <p className="mt-3 text-sm text-ink-2">
                      {tc("tryAnotherRarityOrCategory")}
                    </p>
                  )}
                </div>
              ) : null}
              {viewMode !== "panini" && ownedCopies > 0 && loadError && (
                <p role="alert" className="mb-4 text-sm text-danger-ink">
                  {tc("couldntRefreshYourCardsYourLastLoadedCollection")}{" "}
                  {onRetryLoad && (
                    <button
                      type="button"
                      className="underline"
                      onClick={onRetryLoad}
                    >
                      {tc("tryAgain")}
                    </button>
                  )}
                </p>
              )}
              {unlocking && selecting && (
                <p ref={unlockHintRef} className="yk-unlock-hint">
                  <ProtectedIcon open size={17} />
                  {tc("unlockHint")}
                </p>
              )}
              {viewMode !== "panini" && (
                <ul
                  id="collection-cards-list"
                  tabIndex={0}
                  ref={cardsGridRef}
                  className={`yk-card-grid yk-collection-grid`}
                  aria-label={tc("ownedCardGroups")}
                >
                  <CollectionVisit
                    key={
                      readOnly
                        ? displayStorageKey
                        : displayStorageKey + ":" + activePage
                    }
                  >
                    {visibleGroups.map((group, position) => {
                      const card = group.representative;
                      if (localPreview && renderPreviewCard && !selecting) {
                        const slot = renderPreviewCard(card, () =>
                          viewCopy(card)
                        );
                        if (slot)
                          return (
                            <li key={group.key} className="min-w-0">
                              {slot}
                            </li>
                          );
                      }
                      const copyCount = group.copyCount ?? group.cards.length;
                      const meta = presentation[card.instanceId];
                      const canReveal =
                        checkGrid &&
                        (card.rarity === "LR" || card.rarity === "SSR");
                      if (
                        canReveal &&
                        gridEditions.checking &&
                        !card.mysteryEdition
                      )
                        return <li key={group.key}>{mysteryPlaceholder}</li>;
                      const mystery =
                        canReveal &&
                        (card.mysteryEdition ||
                          gridEditions.origins?.has(card.instanceId));
                      const eligible = eligibleCopies(
                        group.cards,
                        id => !!presentation[id]?.frozen
                      );
                      const checked =
                        eligible.length > 0 &&
                        eligible.every(copy => selection.has(copy.instanceId));
                      const partial =
                        !checked &&
                        eligible.some(copy => selection.has(copy.instanceId));
                      const frozenCount = group.cards.filter(
                        copy => presentation[copy.instanceId]?.frozen
                      ).length;
                      const lockedCount = group.cards.filter(
                        copy => copy.locked
                      ).length;
                      const cardStatus = (
                        <>
                          {group.cards.some(
                            copy => presentation[copy.instanceId]?.isNew
                          ) && (
                            <span className="absolute top-3 left-3 rounded-badge bg-accent-gold px-2 py-1 text-[10px] font-bold text-void">
                              {tc("new")}
                            </span>
                          )}
                          {lockedCount > 0 && (
                            <span
                              className="yk-group-locked"
                              aria-label={tc("protectedCard")}
                              title={tc("protectedCard")}
                            >
                              <ProtectedIcon size={16} />
                            </span>
                          )}
                          {lockedCount === 0 && frozenCount > 0 && (
                            <span className="yk-group-frozen">
                              {frozenCount}
                              {tc("inAuction")}
                            </span>
                          )}
                        </>
                      );
                      return (
                        <li key={group.key} className="min-w-0">
                          {mystery ? (
                            <Suspense fallback={mysteryPlaceholder}>
                              <LiveMysteryCard
                                key={card.instanceId}
                                card={card}
                                position={position}
                                status={cardStatus}
                                onOpen={() => viewCopy(card)}
                                art={{
                                  ...meta,
                                  christmasEffectDisabled:
                                    isChristmasEffectDisabled(card),
                                  cosmetics: readOnly
                                    ? card.cosmetics
                                    : cardCosmetics?.equipped[card.instanceId],
                                  firstLrCopy: group.firstLrCopy,
                                  copyInstanceIds: group.cards.map(
                                    copy => copy.instanceId
                                  ),
                                  imageSizes: COLLECTION_CARD_IMAGE_SIZES,
                                  animated: !readOnly,
                                  rarityAccessory: copyCount > 1 && (
                                    <span className="yk-collection-copy-count">
                                      ×{copyCount}
                                    </span>
                                  )
                                }}
                              />
                            </Suspense>
                          ) : (
                            <button
                              type="button"
                              disabled={
                                selecting && (bulkBusy || eligible.length === 0)
                              }
                              className={`yk-collection-card ${selecting && (checked || partial) ? "yk-selected-card" : ""}`}
                              aria-label={tc("groupAria", {
                                action: selecting ? "select" : "view",
                                name: card.name,
                                rarity: card.rarity,
                                count: copyCount
                              })}
                              aria-pressed={selecting ? checked : undefined}
                              aria-haspopup={selecting ? undefined : "dialog"}
                              onClick={() =>
                                selecting
                                  ? toggleGroup(group.cards)
                                  : viewCopy(card)
                              }
                            >
                              <CardShell interactive={false}>
                                <YokaiCard
                                  {...card}
                                  christmasEffectDisabled={isChristmasEffectDisabled(
                                    card
                                  )}
                                  cosmetics={
                                    readOnly
                                      ? card.cosmetics
                                      : cardCosmetics?.equipped[card.instanceId]
                                  }
                                  firstLrCopy={group.firstLrCopy}
                                  copyInstanceIds={group.cards.map(
                                    copy => copy.instanceId
                                  )}
                                  image={card.image}
                                  {...meta}
                                  animated={!readOnly}
                                  imageSizes={COLLECTION_CARD_IMAGE_SIZES}
                                  rarityAccessory={
                                    group.copyCount !== undefined
                                      ? group.copyCount > 1 && (
                                          <span className="yk-collection-copy-count">
                                            ×{group.copyCount}
                                          </span>
                                        )
                                      : group.cards.length > 1 && (
                                          <span className="yk-collection-copy-count">
                                            ×{group.cards.length}
                                          </span>
                                        )
                                  }
                                />
                              </CardShell>
                              {selecting && eligible.length > 0 && (
                                <span
                                  className={`yk-selection-check ${checked || partial ? "yk-checked" : ""}`}
                                >
                                  {checked ? "✓" : partial ? "−" : ""}
                                </span>
                              )}
                              {cardStatus}
                            </button>
                          )}
                          {!renderCardControls && (
                            <CollectionCardMeta
                              edition={
                                isChristmasEditionCard(card)
                                  ? "christmas"
                                  : isBlackoutCard(card)
                                    ? "blackout"
                                    : undefined
                              }
                              instanceIds={group.cards.map(
                                copy => copy.instanceId
                              )}
                            />
                          )}
                          {renderCardControls?.(group)}
                        </li>
                      );
                    })}
                  </CollectionVisit>
                </ul>
              )}
              {viewMode !== "panini" && matchingGroups > 0 && (
                <CardPagination
                  page={activePage}
                  total={matchingGroups}
                  pageSize={pageSize}
                  onPageChange={setPage}
                  scrollTargetId="collection-cards-list"
                >
                  <label>
                    {tc("cardsPerPage")}
                    <select
                      value={
                        manualPageSize ??
                        (showAutoSize ? "auto" : DEFAULT_CARD_PAGE_SIZE)
                      }
                      onChange={event => {
                        const value = event.target.value;
                        const auto =
                          value === "auto" ||
                          (!showAutoSize &&
                            Number(value) === DEFAULT_CARD_PAGE_SIZE);
                        setManualPageSize(auto ? null : Number(value));
                        cardsGridRef.current?.scrollIntoView({
                          block: "start"
                        });
                        setPage(1);
                      }}
                    >
                      {showAutoSize && (
                        <option value="auto">
                          {tc("autoSize", { count: autoPageSize })}
                        </option>
                      )}
                      {CARD_PAGE_SIZES.map(size => (
                        <option key={size} value={size}>
                          {size}
                        </option>
                      ))}
                    </select>
                  </label>
                </CardPagination>
              )}
              {selecting && (
                <SelectionBar
                  itemLabel="exemplaire"
                  count={selectedCards.length}
                  value={selectedValue}
                  busy={bulkBusy}
                  selectingAll={selectAllBusy}
                  destroying={bulkDiscardBusy}
                  error={
                    selectAllError ||
                    bulkLockError ||
                    bulkFolderError ||
                    bulkDiscardError
                  }
                  actions={
                    <>
                      {(unlocking || onLockCards) && (
                        <Button
                          variant="secondary"
                          disabled={!selectedCards.length || bulkBusy}
                          onClick={confirmSelectionLock}
                        >
                          <ProtectedIcon open={unlocking} />
                          {tc(unlocking ? "reviewUnlock" : "lockSelectedCards")}
                        </Button>
                      )}
                      {!unlocking && onMoveCards && (
                        <div className="yk-selection-folder">
                          <label htmlFor="selection-folder" className="sr-only">
                            {tc("destinationFolder")}
                          </label>
                          <select
                            id="selection-folder"
                            value={bulkFolderTarget}
                            disabled={bulkBusy}
                            onChange={event => {
                              setBulkFolderTarget(event.target.value);
                              setBulkFolderError("");
                            }}
                          >
                            <option value="">{tc("chooseAFolder")}</option>
                            <option value="unfiled">{tc("noFolder")}</option>
                            {folders.map(item => (
                              <option key={item.id} value={item.id}>
                                {item.name}
                              </option>
                            ))}
                          </select>
                          <Button
                            variant="secondary"
                            disabled={
                              !selectedCards.length ||
                              !bulkFolderTarget ||
                              bulkBusy
                            }
                            onClick={() => void moveSelection()}
                          >
                            {bulkFolderBusy ? tc("moving") : tc("move")}
                          </Button>
                        </div>
                      )}
                    </>
                  }
                  onAll={() => void selectAll()}
                  onNone={() => setSelection(new Set())}
                  onDestroy={
                    unlocking
                      ? undefined
                      : () => {
                          setBulkLockError("");
                          setBulkDiscardError("");
                          setBulkFolderError("");
                          setAcceptedDiscard("");
                          setBulkDiscardConfirm(true);
                        }
                  }
                  onClose={() => {
                    setBulkLockError("");
                    setSelecting(false);
                    setSelection(new Set());
                    setBulkFolderTarget("");
                    setBulkFolderError("");
                  }}
                />
              )}
            </div>
          </div>
        </>
      )}
      {lockNotice && (
        <Toast message={lockNotice} onDismiss={() => setLockNotice("")} />
      )}
      {lockDialog && (
        <Modal
          open
          onClose={() => {
            if (!bulkLockBusy) setLockDialog(null);
          }}
          title={tc(
            lockDialog.action === "lock"
              ? "lockSelectedCards"
              : "unlockSelection"
          )}
          className={
            lockDialog.action === "unlock"
              ? "yk-discard-review-modal yk-unlock-review"
              : "yk-lock-confirm"
          }
        >
          <p aria-live="polite" className="text-sm leading-6 text-ink-2">
            {tc(
              lockDialog.action === "lock"
                ? "lockSelectionBody"
                : "unlockSelectionBody",
              { count: lockDialog.cards.length }
            )}
          </p>
          {lockDialog.action === "unlock" && (
            <CollectionDiscardReview
              mode="unlock"
              cards={lockDialog.cards}
              cosmetics={cardCosmetics?.equipped}
              christmasDisabled={cardCosmetics?.christmasDisabled}
              disabled={bulkLockBusy || !!unlockError}
              onRemove={id => {
                setLockDialog(
                  current =>
                    current && {
                      ...current,
                      cards: current.cards.filter(
                        card => card.instanceId !== id
                      )
                    }
                );
                setSelection(current => {
                  const next = new Set(current);
                  next.delete(id);
                  return next;
                });
              }}
            />
          )}
          {unlockError && (
            <p role="alert" className="mt-3 text-sm text-danger-ink">
              {unlockError}
            </p>
          )}
          <div className="yk-discard-review-actions">
            <Button
              variant="secondary"
              data-discard-cancel
              disabled={bulkLockBusy}
              onClick={() => setLockDialog(null)}
            >
              {tc("cancel")}
            </Button>
            <Button
              disabled={
                bulkLockBusy || !!unlockError || !lockDialog.cards.length
              }
              onClick={() => void applyLockChange()}
            >
              <ProtectedIcon open={lockDialog.action !== "lock"} />
              {bulkLockBusy
                ? tc(
                    lockDialog.action === "lock"
                      ? "lockingCards"
                      : "unlockingCards"
                  )
                : tc(
                    lockDialog.action === "lock"
                      ? "confirmLockCount"
                      : "confirmUnlockCount",
                    { count: lockDialog.cards.length }
                  )}
            </Button>
          </div>
        </Modal>
      )}
      <Modal
        open={!!selected && !discardConfirm && !auctionOpen && !evolveConfirm}
        onClose={closeDetail}
        title={customizing ? tCosmetic("customize") : tc("cardDetails")}
        hideTitle={!customizing && !detailOnly && !readOnly}
        headerActions={
          !customizing && !detailOnly && !readOnly
            ? detailUtilityActions
            : undefined
        }
        className={`yk-card-detail-modal ${!detailOnly && !readOnly ? "yk-card-detail-compact" : ""}${customizing ? " yk-card-detail-customizing" : ""}`}
      >
        {selected && (
          <div
            className={`yk-detail-grid${customizing ? " yk-detail-grid-customizing" : ""}`}
          >
            <div className="yk-detail-side">
              {!readOnly &&
              (previewAction ||
                (!localPreview && pathname === "/collection")) ? (
                <CardCosmeticEntry
                  key={selected.instanceId}
                  finishPreview={cosmeticPreview?.finish}
                  customizing={customizing}
                  busy={cosmeticBusy}
                  frozen={!!selectedMeta?.frozen}
                  onCustomize={previewAction ?? (() => setCustomizing(true))}
                  onBack={backToCardDetails}
                  customizeButtonRef={customizeButtonRef}
                  customizeActionsRef={setCustomizeActions}
                >
                  {previewArt || (
                    <YokaiCard
                      {...selected}
                      masterCard={
                        masterCardFor(prestige, selected.id) ??
                        selected.masterCard
                      }
                      prestigeStage={prestigeStage}
                      prestige={
                        hasPrestige(prestige, selected.id, selected.rarity) ||
                        selected.prestige
                      }
                      image={selected.image}
                      {...selectedMeta}
                      fallbackImage={selected.catalogueImage}
                      cosmetics={detailCosmetics || undefined}
                      christmasEffectDisabled={
                        cosmeticPreview?.christmas === undefined
                          ? isChristmasEffectDisabled(selected)
                          : cosmeticPreview.christmas === "disabled"
                      }
                      christmasMotion="full"
                    />
                  )}
                </CardCosmeticEntry>
              ) : previewArt ? (
                <div className="yk-detail-art">{previewArt}</div>
              ) : (
                <div className="yk-detail-art">
                  <YokaiCard
                    {...selected}
                    masterCard={
                      masterCardFor(prestige, selected.id) ??
                      selected.masterCard
                    }
                    prestigeStage={prestigeStage}
                    prestige={
                      hasPrestige(prestige, selected.id, selected.rarity) ||
                      selected.prestige
                    }
                    image={selected.image}
                    {...selectedMeta}
                    fallbackImage={selected.catalogueImage}
                    christmasMotion="full"
                  />
                </div>
              )}
              {!certificate && folderPicker}
              {!readOnly && !customizing && certificate}
            </div>
            <div className="yk-detail-info" inert={customizing}>
              {(detailOnly || readOnly) && (
                <header className="yk-detail-header">
                  <div className="yk-detail-heading">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`text-sm font-bold tracking-widest ${rarityText[selected.rarity]}`}
                      >
                        {previewArt && selected.isEvolved && !selected.shiny
                          ? `${selected.rarity} INFINITY`
                          : cardRarityLabel(
                              selected.rarity,
                              selected.shiny,
                              selected.isEvolved
                            )}
                      </span>
                    </div>
                    <div className="yk-detail-title-row">
                      <h3 className="font-display text-[28px] leading-tight">
                        {selected.name}
                      </h3>
                    </div>
                  </div>
                  {lockError && (
                    <p role="alert" className="mt-2 text-xs text-danger">
                      {tError(gameErrorKey(lockError))}
                    </p>
                  )}
                  {detailUtilityActions}
                </header>
              )}
              {!detailOnly && !readOnly && lockError && (
                <p role="alert" className="text-xs text-danger">
                  {tError(gameErrorKey(lockError))}
                </p>
              )}
              {(selectedGroup?.cards.length ?? 0) > 1 && (
                <div className="yk-copy-picker">
                  <span className="yk-section-title">
                    {tc("displayedCopy")}
                  </span>
                  <div>
                    {selectedGroup?.cards.map((card, index) => (
                      <button
                        type="button"
                        key={card.instanceId}
                        aria-label={tc("copyProtected", {
                          index: index + 1,
                          locked: String(!!card.locked),
                          shiny:
                            card.rarity === "SSR" &&
                            (card.shiny || card.isEvolved)
                              ? "infinity"
                              : String(card.shiny)
                        })}
                        aria-pressed={card.instanceId === selected.instanceId}
                        onClick={() => viewCopy(card, true)}
                      >
                        <span>
                          {index + 1}
                          {card.rarity === "SSR" &&
                          (card.shiny || card.isEvolved) ? (
                            <span aria-hidden="true"> ∞</span>
                          ) : (
                            card.shiny && <span aria-hidden="true"> ✧</span>
                          )}
                          {card.customImageUrl ? " ✦" : ""}
                          <MysteryEdition
                            marker
                            instanceId={card.instanceId}
                            mysteryEdition={card.mysteryEdition}
                            mysteryEditionChecked={card.mysteryEditionChecked}
                          />
                        </span>
                        {card.locked ? (
                          <ProtectedIcon size={12} />
                        ) : presentation[card.instanceId]?.frozen ? (
                          " ⏳"
                        ) : (
                          ""
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {!previewArt && (
                <MysteryEdition
                  details
                  instanceId={selected.instanceId}
                  mysteryEdition={selected.mysteryEdition}
                  mysteryEditionChecked={selected.mysteryEditionChecked}
                />
              )}
              <dl className="yk-detail-facts">
                {selected.anime?.trim() && (
                  <div>
                    <dt>{tc("license")}</dt>
                    <dd>
                      <Link
                        className="underline underline-offset-4 hover:text-ink"
                        href={`/catalog?q=${encodeURIComponent(selected.anime.trim())}`}
                      >
                        {formatLicenseName(selected.anime.trim())}
                      </Link>
                    </dd>
                  </div>
                )}
                <div>
                  <dt>{tc("category")}</dt>
                  <dd>
                    <Link
                      className="underline underline-offset-4 hover:text-ink"
                      href={`/catalog?category=${encodeURIComponent(selected.category)}`}
                    >
                      {selected.category}
                    </Link>
                  </dd>
                </div>
                <div>
                  <dt>{tc("obtainedOn")}</dt>
                  <dd>{formatDate(selected.obtainedAt, true)}</dd>
                </div>
                <div>
                  <dt>{tc("copies")}</dt>
                  <dd>{selectedGroup?.cards.length ?? 1}</dd>
                </div>
                {selectedMeta?.marketValue != null && (
                  <div>
                    <dt>{tc("marketValue")}</dt>
                    <dd>
                      <Karas amount={selectedMeta.marketValue} />
                    </dd>
                  </div>
                )}
              </dl>

              {readOnly && certificate}
              {selectedGroupFrozen &&
                (adminRemoval ? (
                  <Feedback tone="error" title={tc("cardCurrentlyAtAuction")}>
                    Administrative removal will also cancel the listing and
                    automatically refund the highest bidder.
                  </Feedback>
                ) : (
                  <Feedback tone="error" title={tc("cardFrozenWhileInAuction")}>
                    {tc("thisCardCantBeListedAgainOrDestroyed")}
                  </Feedback>
                ))}
              {resolvedTradeHref && !selected.locked && (
                <Link
                  onClick={
                    previewAction
                      ? event => {
                          event.preventDefault();
                          previewAction();
                        }
                      : undefined
                  }
                  className="yk-button yk-button-primary mt-6 flex w-full justify-center"
                  href={resolvedTradeHref(selected)}
                >
                  {tc("offerATrade")}
                </Link>
              )}
              {!readOnly && (onCreateAuction || canEvolve || !customizing) && (
                <div className="yk-detail-actions">
                  {onCreateAuction && (
                    <Button
                      className="w-full"
                      disabled={
                        commerce !== "allowed" ||
                        selected.locked ||
                        selectedGroupFrozen
                      }
                      onClick={() => void openAuction()}
                    >
                      {selected.locked
                        ? tc("cardLocked")
                        : selectedGroupFrozen
                          ? tc("cardFrozenWhileInAuction")
                          : tc("listForAuction")}
                    </Button>
                  )}
                  {customizing && <CommerceNotice state={commerce} />}
                  {!customizing && (!localPreview || previewAction) && (
                    <CardRequests
                      onPreview={previewAction}
                      key={selected.instanceId}
                      card={selected}
                      onSold={id => {
                        onRequestSold?.(id);
                        closeDetail();
                      }}
                    />
                  )}
                  {canEvolve && (
                    <div className="yk-detail-evolve">
                      <div className="yk-detail-progress-copy">
                        <strong>
                          {selected.rarity === "LR"
                            ? tc(
                                evolutionShiny
                                  ? "lrShinyRecipe"
                                  : "lrNormalRecipe"
                              )
                            : tc("evolutionProgress")}
                        </strong>
                        <span>
                          {evolvableCopies}/{evolutionRequired}
                          {tc("copiesLeadingSpace")}
                        </span>
                      </div>
                      <div
                        className="yk-detail-progress"
                        role="progressbar"
                        aria-label={
                          selected.rarity === "LR"
                            ? tc("progressTowardLrEvolution")
                            : tc("progressTowardSsrEvolution")
                        }
                        aria-valuemin={0}
                        aria-valuemax={evolutionRequired}
                        aria-valuenow={Math.min(
                          evolvableCopies,
                          evolutionRequired
                        )}
                      >
                        <span
                          style={{
                            width: `${(Math.min(evolvableCopies, evolutionRequired) / evolutionRequired) * 100}%`
                          }}
                        />
                      </div>
                      <Button
                        variant="secondary"
                        disabled={
                          evolvableCopies < evolutionRequired ||
                          evolving ||
                          !onEvolve
                        }
                        onClick={() => {
                          setEvolutionSelection(
                            new Set(
                              orderEvolutionCopies(
                                evolvableCards,
                                selected.instanceId
                              )
                                .slice(0, evolutionRequired)
                                .map(card => card.instanceId)
                            )
                          );
                          setEvolutionImageSourceId(selected.instanceId);
                          setAcceptedEditions("");
                          setEvolutionError("");
                          setEvolveConfirm(true);
                        }}
                        aria-label={tc("evolveTarget")}
                      >
                        {tc.rich("evolveTargetIcon", {
                          infinity: () => (
                            <svg
                              width="24"
                              height="16"
                              viewBox="0 4 24 16"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="M6 16c5 0 7-8 12-8a4 4 0 0 1 0 8c-5 0-7-8-12-8a4 4 0 1 0 0 8Z" />
                            </svg>
                          )
                        })}
                      </Button>
                    </div>
                  )}
                  {evolutionError && (
                    <p role="alert" className="text-xs text-danger">
                      {tError(gameErrorKey(evolutionError))}
                    </p>
                  )}
                </div>
              )}
              {certificate && folderPicker}
              {!readOnly && onSetCustomImage && (
                <details className="yk-detail-image">
                  <summary>
                    {tc("customizeImage")}
                    <svg
                      aria-hidden="true"
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.8"
                    >
                      <path d="m7 10 5 5 5-5" />
                    </svg>
                  </summary>
                  <div className="yk-detail-image-content">
                    <div className="yk-detail-image-row">
                      <input
                        id="detail-custom-image"
                        type="url"
                        disabled={!pro || imageBusy}
                        value={customImageUrl}
                        onChange={event => {
                          setCustomImageUrl(event.target.value);
                          setImageError("");
                        }}
                        placeholder="https://i.imgur.com/image.jpg"
                        aria-label={tc("customImgurOrPinterestImageLink")}
                        className="auth-input"
                      />
                      <Button
                        variant="secondary"
                        disabled={!pro || imageBusy || !customImageUrl.trim()}
                        onClick={() =>
                          void saveCustomImage(customImageUrl.trim())
                        }
                      >
                        {imageBusy ? tc("saving") : tc("apply")}
                      </Button>
                    </div>
                    {!pro && (
                      <ProFeatureNotice feature={tc("customCardArtwork")} />
                    )}
                    <p className="yk-detail-hint">
                      {tc("linkHttpsIImgurComHttpsImgurCom")}
                      {selected.customImageUrl && (
                        <>
                          {" "}
                          ·{" "}
                          <button
                            type="button"
                            className="yk-detail-link"
                            disabled={imageBusy}
                            onClick={() => void saveCustomImage(null)}
                          >
                            {tc("restoreOriginalImage")}
                          </button>
                        </>
                      )}
                    </p>
                    {imageError && (
                      <p role="alert" className="mt-2 text-xs text-danger">
                        {tError(gameErrorKey(imageError))}
                      </p>
                    )}
                  </div>
                </details>
              )}
              {(!readOnly || adminRemoval) && (onDiscardMany || onDiscard) && (
                <div className="yk-detail-danger">
                  <Button
                    variant="danger"
                    disabled={discardBusy || destructibleCards.length === 0}
                    onClick={() => {
                      setDiscardQuantity(1);
                      setDiscardError("");
                      setAcceptedDiscard("");
                      setDiscardConfirm(true);
                    }}
                  >
                    {adminRemoval
                      ? "Remove from collection"
                      : tc("destroyCopies")}
                  </Button>
                </div>
              )}
            </div>
            {customizing && (
              <CardCustomizer
                key={selected.instanceId}
                instanceId={selected.instanceId}
                inventory={cardCosmetics}
                offers={cosmeticOffers}
                rarity={selected.rarity}
                isEvolved={selected.isEvolved}
                christmasEdition={
                  selected.rarity === "LR" && isChristmasEditionCard(selected)
                }
                christmasEffectDisabled={isChristmasEffectDisabled(selected)}
                christmasToggleTarget={customizeActions}
                busy={cosmeticBusy}
                onBusyChange={setCosmeticBusy}
                onViewEquipped={viewEquippedCosmetic}
                onInventory={inventory => {
                  setCardCosmetics(inventory);
                  if (cosmeticFilter?.equippedOnly)
                    setCosmeticPageRevision(revision => revision + 1);
                }}
                onPreview={setCosmeticPreview}
              />
            )}
          </div>
        )}
      </Modal>
      <Modal
        open={evolveConfirm && !!selected}
        onClose={() => {
          if (!evolving) {
            setEvolveConfirm(false);
            setEvolutionError("");
          }
        }}
        title={
          selected?.rarity === "LR"
            ? tc("confirmLrEvolution")
            : tc("confirmSsrEvolution")
        }
        className={`yk-evolution-modal ${selected?.rarity === "LR" ? "yk-evolution-modal-lr" : ""}`}
      >
        {selected && (
          <>
            <div className="yk-evolution-body">
              <section
                className="yk-evolution-result"
                aria-label={tc("evolutionResult")}
              >
                <div className="yk-evolution-result-art" aria-hidden="true">
                  <YokaiCard
                    {...selected}
                    image={
                      evolutionImageSource?.customImageUrl ||
                      selected.catalogueImage ||
                      selected.image
                    }
                    fallbackImage={selected.catalogueImage}
                    shiny={selected.rarity === "SSR" || evolutionShiny}
                    instanceId={undefined}
                    mysteryEdition={inheritedEdition}
                    isEvolved
                    animated={false}
                  />
                </div>
                <div className="yk-evolution-result-info">
                  <p className="yk-evolution-eyebrow">{tc("theNextForm")}</p>
                  <h3>{selected.name}</h3>
                  <span className="yk-evolution-result-rarity">
                    {tc("evolutionPrefix", {
                      rarity: selected?.rarity ?? "SSR"
                    })}
                    {tc("fusionResult", {
                      rarity: selected.rarity,
                      shiny: String(evolutionShiny)
                    })}
                  </span>
                  <p>
                    {tc("fusionCombine", {
                      count: evolutionRequired,
                      rarity: evolutionShiny ? "LR Shiny" : selected.rarity
                    })}
                  </p>
                  <p className="yk-evolution-image-kept">
                    {evolutionImageSource
                      ? tc("evolutionImageKept", {
                          rarity: selected?.rarity ?? "SSR"
                        })
                      : tc("theOriginalImageWillBeUsed")}
                  </p>
                  <div
                    className="yk-evolution-recipe"
                    aria-label={tc("evolutionRecipe", {
                      count: evolutionRequired,
                      rarity: selected?.rarity ?? "SSR"
                    })}
                  >
                    <span>
                      {evolutionRequired}
                      {tc("copiesLeadingSpace")}
                    </span>
                    <span aria-hidden="true">→</span>
                    <strong>
                      {tc("evolutionResultLabel", {
                        rarity: selected?.rarity ?? "SSR"
                      })}
                    </strong>
                  </div>
                </div>
              </section>
              {inheritedEdition && (
                <MysteryEdition details mysteryEdition={inheritedEdition} />
              )}
              <div className="yk-evolution-selection-heading">
                <div>
                  <h3>{tc("chooseYourCopies")}</h3>
                  <p>
                    {tc("chooseExactly")}
                    {evolutionRequired}
                    {tc("evolutionCustomCarry", {
                      rarity: selected?.rarity ?? "SSR"
                    })}
                  </p>
                </div>
                <span
                  className="yk-evolution-counter"
                  role="status"
                  aria-live="polite"
                >
                  {evolutionCards.length}
                  <span>/ {evolutionRequired}</span>
                </span>
              </div>
              <ul
                className="yk-evolution-copies"
                aria-label={tc("copiesToConsume")}
              >
                {evolvableCards.map(card => {
                  const index =
                    selectedGroup?.cards.findIndex(
                      copy => copy.instanceId === card.instanceId
                    ) ?? -1;
                  const checked = evolutionSelection.has(card.instanceId);
                  const editionIndex = fusionEditions.findIndex(
                    e => e.id === card.instanceId
                  );
                  const outcome =
                    editionIndex < 0
                      ? ""
                      : tc(editionIndex === 0 ? "keptFrame" : "lostEdition");
                  return (
                    <li key={card.instanceId}>
                      <button
                        type="button"
                        className="yk-evolution-copy"
                        aria-pressed={checked}
                        aria-label={
                          tc("copyObtained", {
                            index: index + 1,
                            date: formatDate(card.obtainedAt, true),
                            custom: String(!!card.customImageUrl),
                            shiny: String(card.shiny)
                          }) + (outcome ? " · " + outcome : "")
                        }
                        disabled={evolving}
                        onClick={() => toggleEvolutionCard(card.instanceId)}
                      >
                        <span
                          className="yk-evolution-copy-art"
                          aria-hidden="true"
                        >
                          <YokaiCard {...card} animated={false} />
                          <span className="yk-evolution-copy-check">
                            {checked ? "✓" : "+"}
                          </span>
                        </span>
                        <strong>
                          {tc("copy")}
                          {String(index + 1).padStart(2, "0")}
                          <MysteryEdition
                            marker
                            instanceId={card.instanceId}
                            mysteryEdition={card.mysteryEdition}
                          />
                          {card.shiny && <span aria-hidden="true"> ✧</span>}
                        </strong>
                        <span
                          className="yk-evolution-copy-state"
                          data-lost={editionIndex > 0}
                        >
                          {outcome || (checked ? tc("selected") : tc("select"))}
                        </span>
                        <span className="yk-evolution-copy-date">
                          {formatDate(card.obtainedAt, true)}
                        </span>
                        <span className="yk-evolution-copy-folder">
                          {folders.find(folder => folder.id === card.folderId)
                            ?.name ?? tc("noFolder")}
                        </span>
                        <span
                          className={`yk-evolution-copy-image ${card.customImageUrl ? "has-custom-image" : ""}`}
                        >
                          {tc("image")}{" "}
                          {card.customImageUrl
                            ? tc("customCanBeKept")
                            : tc("original")}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
              {evolutionImageCards.length > 1 && (
                <fieldset
                  className="yk-evolution-image-choice"
                  disabled={evolving}
                >
                  <legend>{tc("chooseTheCustomImageToKeep")}</legend>
                  <p>{tc("onlyOneImageIsCarriedOverThePreview")}</p>
                  <div>
                    {evolutionImageCards.map(card => (
                      <label key={card.instanceId}>
                        <input
                          type="radio"
                          name="evolution-image"
                          value={card.instanceId}
                          checked={
                            evolutionImageSource?.instanceId === card.instanceId
                          }
                          onChange={() =>
                            setEvolutionImageSourceId(card.instanceId)
                          }
                        />
                        {tc("copyLabel")}{" "}
                        {String(
                          selectedGroup!.cards.findIndex(
                            copy => copy.instanceId === card.instanceId
                          ) + 1
                        ).padStart(2, "0")}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
              <p className="yk-evolution-notice" role="status">
                {tc("fusionConsumption", {
                  count: evolutionRequired,
                  rarity: selected.rarity,
                  shiny: String(evolutionShiny)
                })}
              </p>
            </div>
            <div className="yk-evolution-footer">
              <EditionCheckStatus check={fusion} />
              {fusionEditions.length > 1 && (
                <div className="yk-fusion-warning">
                  <p role="alert" id="fusion-edition-warning">
                    {tc("editionSacrifice", {
                      count: fusionEditions.length,
                      date: format.dateTime(
                        new Date(inheritedEdition.closedAt),
                        {
                          day: "2-digit",
                          month: "2-digit",
                          year: "numeric",
                          timeZone: "Europe/Paris"
                        }
                      ),
                      lost: fusionEditions.length - 1
                    })}
                  </p>
                  <label>
                    <input
                      type="checkbox"
                      checked={!requiresConsent}
                      disabled={evolving}
                      aria-describedby="fusion-edition-warning"
                      onChange={event =>
                        setAcceptedEditions(
                          event.target.checked ? editionKey : ""
                        )
                      }
                    />
                    {tc("acceptEditionLoss")}
                  </label>
                </div>
              )}
              {selected.rarity === "LR" && shinyConsumed > 0 && (
                <p className="text-xs text-warning" role="alert">
                  {tc("shinySacrifice", { count: shinyConsumed })}
                </p>
              )}
              {evolutionError && (
                <p role="alert" className="text-sm text-danger">
                  {tError(gameErrorKey(evolutionError))}
                </p>
              )}
              <div className="yk-evolution-actions">
                <span className="yk-evolution-footer-summary">
                  {evolutionCards.length === evolutionRequired
                    ? !fusionBlocked && tc("readyToEvolve")
                    : tc("selectMoreCopies", {
                        count: evolutionRequired - evolutionCards.length
                      })}
                </span>
                <Button
                  variant="secondary"
                  disabled={evolving}
                  onClick={() => setEvolveConfirm(false)}
                >
                  {tc("cancel")}
                </Button>
                <Button
                  disabled={fusionBlocked}
                  onClick={() => void evolveSelected()}
                  className="yk-evolution-submit"
                >
                  {evolving
                    ? tc("evolving")
                    : tc("fusionConfirm", {
                        rarity: selected.rarity,
                        shiny: String(evolutionShiny)
                      })}
                </Button>
              </div>
            </div>
          </>
        )}
      </Modal>
      {!readOnly && (
        <Modal
          open={bulkDiscardConfirm}
          onClose={() => {
            if (!bulkDiscardBusy) setBulkDiscardConfirm(false);
          }}
          title={tc("destroySelectedCards")}
          className="yk-discard-review-modal"
        >
          <p
            className="yk-discard-review-summary text-sm leading-6 text-ink-2"
            aria-live="polite"
            aria-atomic="true"
          >
            {tc("destroy")}{" "}
            <strong className="text-ink">
              {format.number(selectedCards.length)}{" "}
              {selectedCards.length === 1
                ? tc("countPluralOneCopyOtherCopies", {
                    count: selectedCards.length
                  })
                : tc("countPluralOneCopyOtherCopies", {
                    count: selectedCards.length
                  })}
            </strong>{" "}
            {tc("for")}{" "}
            <strong className="text-karas">
              {format.number(selectedValue ?? 0)} Karas
            </strong>{" "}
            {tc("thisCantBeUndone")}
          </p>
          {discardWarning}
          <CollectionDiscardReview
            cards={reviewedCards}
            cosmetics={cardCosmetics?.equipped}
            christmasDisabled={cardCosmetics?.christmasDisabled}
            disabled={bulkDiscardBusy}
            onRemove={instanceId => {
              if (bulkDiscardBusy) return;
              setSelection(current => {
                const next = new Set(current);
                next.delete(instanceId);
                return next;
              });
              setBulkDiscardError("");
            }}
          />
          {bulkDiscardError && (
            <p role="alert" className="mt-4 text-sm text-danger">
              {tError(gameErrorKey(bulkDiscardError))}
            </p>
          )}
          <div className="yk-discard-review-actions">
            <Button
              variant="secondary"
              data-discard-cancel
              disabled={bulkDiscardBusy}
              onClick={() => setBulkDiscardConfirm(false)}
            >
              {tc("cancel")}
            </Button>
            <Button
              variant="danger"
              disabled={
                discardBlocked ||
                bulkDiscardBusy ||
                !selectedCards.length ||
                selectedValue == null
              }
              onClick={() => void discardSelection()}
            >
              {bulkDiscardBusy ? tc("destroying") : tc("confirmDestruction")}
            </Button>
          </div>
        </Modal>
      )}
      <Modal
        open={discardConfirm && !!selected}
        onClose={() => {
          if (!discardBusy) {
            setDiscardConfirm(false);
            setDiscardError("");
          }
        }}
        title={adminRemoval ? "Remove this card?" : tc("destroyCopiesLabel")}
      >
        {selected && (
          <>
            {adminRemoval ? (
              <p className="text-sm leading-6 text-ink-2">
                Permanently remove this copy of{" "}
                <strong className="text-ink">{selected.name}</strong> from the
                player’s collection? No Karas will be credited. This action is
                irreversible.
              </p>
            ) : (
              <>
                <p className="text-sm leading-6 text-ink-2">
                  {tc("chooseHowManyCopiesOf")}{" "}
                  <strong className="text-ink">{selected.name}</strong>{" "}
                  {tc("toDestroyCopiesWithNoCustomImageAre")}
                </p>
                <div className="yk-quantity-picker">
                  <button
                    type="button"
                    aria-label={tc("destroyOneFewerCopy")}
                    disabled={discardQuantity <= 1 || discardBusy}
                    onClick={() =>
                      setDiscardQuantity(value => Math.max(1, value - 1))
                    }
                  >
                    −
                  </button>
                  <output aria-live="polite">{discardQuantity}</output>
                  <button
                    type="button"
                    aria-label={tc("destroyOneMoreCopy")}
                    disabled={
                      discardQuantity >= destructibleCards.length || discardBusy
                    }
                    onClick={() =>
                      setDiscardQuantity(value =>
                        Math.min(destructibleCards.length, value + 1)
                      )
                    }
                  >
                    +
                  </button>
                  <button
                    type="button"
                    disabled={
                      discardBusy ||
                      discardQuantity === destructibleCards.length
                    }
                    onClick={() => setDiscardQuantity(destructibleCards.length)}
                  >
                    {tc("destroyAll")}
                  </button>
                </div>
                <p className="mt-4 text-sm text-ink-2">
                  {tc("youllDestroy")}{" "}
                  <strong className="text-ink">
                    {format.number(discardCards.length)}{" "}
                    {discardCards.length === 1
                      ? tc("countPluralOneCopyOtherCopies", {
                          count: discardCards.length
                        })
                      : tc("countPluralOneCopyOtherCopies", {
                          count: discardCards.length
                        })}
                  </strong>{" "}
                  {tc("andReceive")}{" "}
                  <strong className="text-karas">
                    {discardValue == null
                      ? undefined
                      : format.number(discardValue)}{" "}
                    Karas
                  </strong>
                  .
                </p>
              </>
            )}
            {destructibleCards.length < (selectedGroup?.cards.length ?? 0) && (
              <p className="mt-2 text-xs text-ink-3">
                {tc("excludedCopiesInAuctions")}{" "}
                {(selectedGroup?.cards.length ?? 0) - destructibleCards.length}.
              </p>
            )}
            {discardWarning}
            {discardError && (
              <p role="alert" className="mt-4 text-sm text-danger">
                {tError(gameErrorKey(discardError))}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-3">
              <Button
                variant="secondary"
                disabled={discardBusy}
                onClick={() => setDiscardConfirm(false)}
              >
                {tc("cancel")}
              </Button>
              <Button
                variant="danger"
                disabled={
                  discardBlocked || discardBusy || discardCards.length === 0
                }
                onClick={() => void discardSelected()}
              >
                {discardBusy
                  ? adminRemoval
                    ? "Removing…"
                    : tc("destroying")
                  : adminRemoval
                    ? "Remove card"
                    : tc("destroyCount", { count: discardCards.length })}
              </Button>
            </div>
          </>
        )}
      </Modal>
      <Modal
        open={auctionOpen && !!selected}
        onClose={closeAuction}
        title={
          auctionDone
            ? localPreview
              ? tc("demoAuctionCreated")
              : tc("cardListedForAuction")
            : tc("listForAuction")
        }
        className="yk-auction-modal"
      >
        {selected &&
          (auctionDone ? (
            <>
              <Feedback
                tone="success"
                title={
                  localPreview
                    ? tc("demoAuctionCreated")
                    : tc("cardListedForAuctionLockedUntilTheAuction")
                }
              >
                {localPreview
                  ? tc("thisListingIsSimulatedNothingWasPublishedTo")
                  : tc("itsNowListedOnTheMarket")}
              </Feedback>
              <div className="mt-6 flex flex-wrap justify-end gap-3">
                <Button variant="secondary" onClick={closeAuction}>
                  {tc("close")}
                </Button>
                {!localPreview && (
                  <Link href="/market" className="yk-button yk-button-primary">
                    {tc("viewMarket")}
                  </Link>
                )}
              </div>
            </>
          ) : (
            <form
              onSubmit={event => {
                event.preventDefault();
                if (Number(auctionPrice) >= 10) void auctionSelected();
              }}
            >
              <div className="yk-auction-modal-grid">
                <div className="yk-auction-modal-art">
                  <YokaiCard
                    {...selected}
                    image={selected.catalogueImage || selected.image}
                    fallbackImage={selected.catalogueImage}
                    cosmetics={equippedCosmetics}
                    christmasEffectDisabled={isChristmasEffectDisabled(
                      selected
                    )}
                  />
                </div>
                <div className="min-w-0">
                  <p
                    className={`text-sm font-bold tracking-widest ${rarityText[selected.rarity]}`}
                  >
                    {cardRarityLabel(
                      selected.rarity,
                      selected.shiny,
                      selected.isEvolved
                    )}
                  </p>
                  <h3 className="mt-1 font-display text-2xl leading-tight">
                    {selected.name}
                  </h3>
                  <label
                    className="mt-5 block text-xs font-semibold tracking-wider text-ink-3 uppercase"
                    htmlFor="auction-price"
                  >
                    {tc("startingBid")}
                  </label>
                  <input
                    id="auction-price"
                    type="number"
                    inputMode="numeric"
                    min="10"
                    value={auctionPrice}
                    onChange={e => setAuctionPrice(e.target.value)}
                    aria-invalid={Number(auctionPrice) < 10 || undefined}
                    className="auth-input mt-2"
                  />
                  <p
                    className={`mt-2 text-xs ${Number(auctionPrice) < 10 ? "text-danger-ink" : "text-ink-3"}`}
                  >
                    {tc("minimum10Karas")}
                  </p>
                  {auctionSuggestionBusy ? (
                    <p className="mt-3 text-xs text-ink-3">
                      {tc("lookingUpMarketValue")}
                    </p>
                  ) : auctionSuggestion != null ? (
                    <div className="yk-auction-suggestion">
                      <span>
                        {tc("suggested")}
                        <Karas amount={auctionSuggestion} />
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setAuctionPrice(String(auctionSuggestion))
                        }
                      >
                        {tc("useThisValue")}
                      </button>
                    </div>
                  ) : null}
                  <fieldset className="mt-5">
                    <legend className="mb-2 text-xs font-semibold tracking-wider text-ink-3 uppercase">
                      {tc("duration")}
                    </legend>
                    <div className="grid grid-cols-3 gap-2">
                      {[
                        ["15", "15 min"],
                        ["30", "30 min"],
                        ["60", "1 h"],
                        ["240", "4 h"],
                        ["720", "12 h"],
                        ["1440", "24 h"]
                      ].map(([value, label]) => (
                        <Chip
                          key={value}
                          active={auctionDuration === value}
                          className="justify-center"
                          onClick={() => setAuctionDuration(value)}
                        >
                          {label}
                        </Chip>
                      ))}
                    </div>
                  </fieldset>
                </div>
              </div>
              <ul className="yk-auction-modal-notes">
                <li>{tc("thisCardWillBeLockedUntilTheAuction")}</li>
                {!localPreview && <li>{tCosmetic("auctionEffectsPolicy")}</li>}
                {selected.customImageUrl && (
                  <li>{tc("thisCardsCustomImageWillBeReset")}</li>
                )}
              </ul>
              {auctionOpen && (
                <MasterWarning
                  action="auction"
                  cards={[
                    {
                      instanceId: selected.instanceId,
                      masterCard:
                        selected.rarity === "LR" && selected.shiny
                          ? undefined
                          : (masterCardFor(prestige, selected.id) ??
                            selected.masterCard)
                    }
                  ]}
                />
              )}
              {auctionError && (
                <p role="alert" className="mt-4 text-sm text-danger">
                  {tError(gameErrorKey(auctionError))}
                </p>
              )}
              <div className="mt-6 flex flex-wrap justify-end gap-3">
                <Button
                  variant="secondary"
                  disabled={auctionBusy}
                  onClick={closeAuction}
                >
                  {tc("cancel")}
                </Button>
                <Button
                  type="submit"
                  disabled={auctionBusy || Number(auctionPrice) < 10}
                  aria-busy={auctionBusy || undefined}
                >
                  {auctionBusy ? tc("listing") : tc("listForAuction")}
                </Button>
              </div>
            </form>
          ))}
      </Modal>
      <CatalogueCardModal
        selected={selectedMissingCard}
        onRequestChange={refreshRequestable}
        onClose={() => setSelectedMissingCard(null)}
      />
      <Modal
        open={!!removingFolder}
        title={tf("deleteTitle")}
        onClose={() => {
          if (!folderBusy) setRemovingFolder(null);
        }}
      >
        <p>{tf("deleteHint", { name: removingFolder?.name ?? "" })}</p>
        {folderDeleteFailed && (
          <p role="alert" className="text-danger">
            {tf("error")}
          </p>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button
            variant="secondary"
            disabled={folderBusy}
            onClick={() => setRemovingFolder(null)}
          >
            {tf("cancel")}
          </Button>
          <Button
            variant="danger"
            disabled={folderBusy}
            aria-busy={folderBusy || undefined}
            onClick={async () => {
              if (!removingFolder || !onDeleteFolder || folderBusy) return;
              setFolderBusy(true);
              setFolderDeleteFailed(false);
              try {
                await onDeleteFolder(removingFolder.id);
                setFolder("");
                setRemovingFolder(null);
              } catch {
                setFolderDeleteFailed(true);
              } finally {
                setFolderBusy(false);
              }
            }}
          >
            {tf("delete")}
          </Button>
        </div>
      </Modal>
    </section>
  );
}
