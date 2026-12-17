"use client";

import { formatLicenseName } from "@/lib/ui/license-name";
import dynamic from "next/dynamic";
import type { Card } from "@/lib/data/cards";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { BinderCover } from "@/components/binder-cover";
import { CollectionCoverEditor } from "@/components/collection-cover-editor";
import { ProfileFolderActions } from "@/components/profile-folder-actions";
import { Button, Modal, Pagination } from "@/components/ui";
import { YokaiCard } from "@/components/yokai-card";
import { MasterRecord } from "@/components/master-record";
import {
  hasPrestige,
  masterCardFor,
  prestigeActive
} from "@/lib/ui/binder-prestige";
import {
  getFriendPaniniAlbumCardsPage,
  type ProfileDetails
} from "@/lib/data/profile";
import type { PaniniAlbumCardPage } from "@/lib/data/cards";
import { binderIdentity } from "@/lib/ui/binder-identity";
import "@/styles/binder-discovery.css";
import "@/styles/profile-favorite-binders.css";

const CatalogueCardModal = dynamic(() =>
  import("@/components/community-views").then(
    module => module.CatalogueCardModal
  )
);

export type ProfileFavoriteAlbum = ProfileDetails["favoriteAlbums"][number] & {
  kind?: "binder" | "folder";
};

const albumName = (album: ProfileFavoriteAlbum) =>
  album.kind === "folder" ? album.license : formatLicenseName(album.license);
type CardLoader = typeof getFriendPaniniAlbumCardsPage;

export function BinderContents({
  ownerId,
  album,
  loadCards,
  canEditCover = false,
  onCardSelect
}: {
  ownerId: string;
  album: ProfileFavoriteAlbum;
  loadCards: CardLoader;
  canEditCover?: boolean;
  onCardSelect?: (card: Card) => void;
}) {
  const t = useTranslations("profileUi");
  const tc = useTranslations("collectionUi");
  const diamondSuffix = " (" + tc("prestige.masterCard") + ")";

  const [page, setPage] = useState(1),
    [ownedOnly, setOwnedOnly] = useState(false),
    [retry, setRetry] = useState(0);
  const identity = binderIdentity(album);
  const requestKey = JSON.stringify([
    ownerId,
    identity,
    page,
    ownedOnly,
    retry
  ]);
  const [result, setResult] = useState<{
    key: string;
    data?: PaniniAlbumCardPage;
    error?: boolean;
  }>();
  const current = result?.key === requestKey ? result : undefined;
  useEffect(() => {
    let active = true;
    void loadCards(ownerId, {
      license: identity,
      page,
      pageSize: 24,
      ownedOnly
    }).then(
      data => {
        if (active) setResult({ key: requestKey, data });
      },
      () => {
        if (active) setResult({ key: requestKey, error: true });
      }
    );
    return () => {
      active = false;
    };
  }, [loadCards, ownerId, identity, page, ownedOnly, requestKey]);
  const data = current?.data;
  const selectedMaster = prestigeActive(data?.prestige)
    ? data?.prestige?.masterCard
    : undefined;
  const masterBadgeLabel =
    data?.prestige?.stage === 3 && prestigeActive(data.prestige)
      ? tc("prestige.rank3")
      : undefined;
  const featured = selectedMaster?.owned
    ? {
        id: selectedMaster.cardId,
        name: selectedMaster.name,
        category: "",
        anime: albumName(album),
        image: selectedMaster.image,
        rarity: selectedMaster.rarity,
        ...data?.items.find(
          card => card.id === selectedMaster.cardId && card.owned
        ),
        prestige: true,
        masterCard: selectedMaster,
        masterBadgeLabel
      }
    : undefined;
  return (
    <div className="yk-profile-binder-contents">
      <header>
        <BinderCover
          image={album.image ?? undefined}
          frame={album.coverFrame}
          license={albumName(album)}
        />
        <div className="yk-profile-binder-detail-copy">
          <strong>{albumName(album)}</strong>
          {data?.prestige?.worldRank && prestigeActive(data.prestige) && (
            <MasterRecord state={data.prestige} />
          )}
          {!!data?.prestige?.stage && prestigeActive(data.prestige) && (
            <span className="text-sm text-karas">
              {" "}
              · {tc(`prestige.rank${data.prestige.stage}`)}
            </span>
          )}
          <p>
            {t("favoriteBinderCardCount", {
              owned: data?.binderOwned ?? album.owned,
              total: data?.binderTotal ?? album.total
            })}
          </p>
          <progress
            max={Math.max(1, data?.binderTotal ?? album.total)}
            value={data?.binderOwned ?? album.owned}
            aria-label={t("completionFor", { license: albumName(album) })}
          />
          {canEditCover && (
            <div className="yk-profile-binder-detail-actions">
              {identity.startsWith("folder:") && (
                <ProfileFolderActions
                  folderId={identity.slice(7)}
                  onUpdated={() => {
                    setPage(1);
                    setRetry(value => value + 1);
                  }}
                />
              )}
              <CollectionCoverEditor
                targetKey={identity}
                name={albumName(album)}
              />
            </div>
          )}
        </div>
      </header>
      {featured && selectedMaster?.name && (
        <button
          type="button"
          className="yk-featured-master"
          onClick={() => onCardSelect?.(featured)}
        >
          <YokaiCard {...featured} />
          <span>
            {tc("prestige.selectedMaster", {
              name: selectedMaster.name
            })}
          </span>
        </button>
      )}
      <label className="yk-profile-binder-owned-filter">
        <input
          type="checkbox"
          checked={ownedOnly}
          onChange={event => {
            setOwnedOnly(event.target.checked);
            setPage(1);
          }}
        />
        {t("favoriteBinderOwnedOnly")}
      </label>
      {!current ? (
        <p className="yk-profile-binder-state" role="status">
          {tc("loadingBinder")}
        </p>
      ) : current.error ? (
        <div className="yk-profile-binder-state" role="alert">
          <p>{t("favoriteBinderLoadError")}</p>
          <Button
            variant="secondary"
            onClick={() => setRetry(value => value + 1)}
          >
            {tc("tryAgain")}
          </Button>
        </div>
      ) : (
        <>
          {data?.items.length ? (
            <ul className="yk-profile-binder-cards">
              {data.items.map(card => (
                <li key={card.id} data-owned={card.owned ? "true" : "false"}>
                  <button
                    type="button"
                    className="yk-profile-binder-card-button"
                    aria-label={tc("viewCard", {
                      name:
                        card.owned && masterCardFor(data.prestige, card.id)
                          ? card.name + diamondSuffix
                          : card.name
                    })}
                    aria-haspopup="dialog"
                    onClick={() => {
                      const selected = {
                        ...card,
                        prestige:
                          card.owned &&
                          (card.prestige ||
                            hasPrestige(data.prestige, card.id, card.rarity)),
                        masterCard: card.owned
                          ? masterCardFor(data.prestige, card.id)
                          : undefined,
                        masterBadgeLabel: card.owned
                          ? masterBadgeLabel
                          : undefined
                      };
                      onCardSelect?.(selected);
                    }}
                  >
                    <YokaiCard
                      {...card}
                      masterCard={
                        card.owned
                          ? masterCardFor(data.prestige, card.id)
                          : undefined
                      }
                      masterBadgeLabel={
                        card.owned ? masterBadgeLabel : undefined
                      }
                      prestige={
                        card.owned &&
                        (card.prestige ||
                          hasPrestige(data.prestige, card.id, card.rarity))
                      }
                      animated={false}
                    />
                  </button>
                  <p className="yk-profile-binder-card-name">
                    {card.name}
                    {card.owned && masterCardFor(data.prestige, card.id)
                      ? diamondSuffix
                      : ""}
                  </p>
                  <small>
                    {t(
                      card.owned
                        ? "favoriteBinderOwned"
                        : "favoriteBinderMissing"
                    )}
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <p className="yk-profile-binder-state">{tc("noCardsFound")}</p>
          )}
          <Pagination
            page={page}
            pageCount={Math.max(1, Math.ceil((data?.total ?? 0) / 24))}
            onPageChange={setPage}
          />
        </>
      )}
    </div>
  );
}

export function ProfileFavoriteBinders({
  ownerId,
  ownerName,
  albums,
  loadCards = getFriendPaniniAlbumCardsPage,
  folderMode = false,
  mixedMode = false,
  canEditCover = false
}: {
  ownerId: string;
  ownerName: string;
  albums: ProfileFavoriteAlbum[];
  loadCards?: CardLoader;
  folderMode?: boolean;
  mixedMode?: boolean;
  canEditCover?: boolean;
}) {
  const t = useTranslations("profileUi");
  const [selectedCard, setSelectedCard] = useState<Card | null>(null);
  const size = 6;
  const [page, setPage] = useState(1),
    [selected, setSelected] = useState<ProfileFavoriteAlbum>();
  const activeAlbum =
    selected &&
    (albums.find(item => binderIdentity(item) === binderIdentity(selected)) ??
      selected);
  const pageCount = Math.max(1, Math.ceil(albums.length / size));
  const activePage = Math.min(page, pageCount);
  const start = (activePage - 1) * size;
  const completed = albums.filter(
    album => album.total > 0 && album.owned >= album.total
  ).length;
  return (
    <section className="yk-profile-surface yk-profile-favorite-binders">
      {mixedMode ? (
        <div className="yk-profile-featured-summary">
          <span>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              aria-hidden="true"
            >
              <rect x="3" y="3" width="7" height="7" rx="1.5" />
              <rect x="14" y="3" width="7" height="7" rx="1.5" />
              <rect x="3" y="14" width="7" height="7" rx="1.5" />
              <rect x="14" y="14" width="7" height="7" rx="1.5" />
            </svg>
            {t("featuredItemTotal", { count: albums.length })}
          </span>
        </div>
      ) : (
        <div className="yk-profile-completion-summary">
          <strong>{completed}</strong>
          <span>
            {t(
              mixedMode
                ? "completedFeaturedItems"
                : folderMode
                  ? "completedFolders"
                  : "completedBinders",
              {
                count: completed
              }
            )}
            <small>
              {t(
                mixedMode
                  ? "featuredItemTotal"
                  : folderMode
                    ? "featuredFolderTotal"
                    : "favoriteBinderTotal",
                {
                  count: albums.length
                }
              )}
            </small>
          </span>
        </div>
      )}
      <ul className="yk-profile-favorite-grid">
        {albums.slice(start, start + size).map(album => (
          <li key={binderIdentity(album)}>
            <button
              type="button"
              className="yk-profile-favorite-binder"
              onClick={() => setSelected(album)}
              aria-label={t(
                folderMode || album.kind === "folder"
                  ? "openFeaturedFolder"
                  : "openFavoriteBinder",
                { license: albumName(album) }
              )}
              aria-haspopup="dialog"
            >
              <BinderCover
                image={album.image ?? undefined}
                frame={album.coverFrame}
                license={albumName(album)}
              />
              <span className="yk-profile-favorite-copy">
                {mixedMode && (
                  <span
                    className="yk-profile-featured-kind"
                    data-kind={album.kind}
                  >
                    <svg
                      width="12"
                      height="12"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      aria-hidden="true"
                    >
                      {album.kind === "folder" ? (
                        <path d="M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
                      ) : (
                        <>
                          <rect x="5" y="3" width="14" height="18" rx="2" />
                          <path d="M9 3v18m-4-6h4M5 9h4" />
                        </>
                      )}
                    </svg>
                    {t(
                      album.kind === "folder"
                        ? "featuredKindFolder"
                        : "featuredKindBinder"
                    )}
                  </span>
                )}
                <strong>
                  {!mixedMode && <span aria-hidden="true">★ </span>}
                  {albumName(album)}
                </strong>
                <span
                  className={
                    mixedMode ? "yk-profile-featured-card-stats" : undefined
                  }
                >
                  {mixedMode ? (
                    t.rich("featuredCardCount", {
                      owned: album.owned,
                      total: album.total,
                      value: chunks => <b>{chunks}</b>
                    })
                  ) : (
                    <span>
                      {t("favoriteBinderCardCount", {
                        owned: album.owned,
                        total: album.total
                      })}
                    </span>
                  )}
                </span>
                <progress
                  max={Math.max(1, album.total)}
                  value={album.owned}
                  aria-label={t("completionFor", { license: albumName(album) })}
                />
                <small>
                  {t("percentComplete", { percent: album.percent })}
                </small>
              </span>
              <span className="yk-profile-favorite-open" aria-hidden="true">
                {mixedMode ? "★" : "↗"}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {albums.length > size && (
        <footer className="yk-profile-favorite-pages">
          <p role="status">
            {t(mixedMode ? "featuredItemRange" : "favoriteBinderRange", {
              from: start + 1,
              to: Math.min(start + size, albums.length),
              total: albums.length
            })}
          </p>
          <Pagination
            page={activePage}
            pageCount={pageCount}
            onPageChange={setPage}
          />
        </footer>
      )}
      <Modal
        open={!!selected && !selectedCard}
        onClose={() => setSelected(undefined)}
        title={
          activeAlbum
            ? t(
                folderMode || activeAlbum.kind === "folder"
                  ? "featuredFolderTitle"
                  : "favoriteBinderTitle",
                {
                  license: albumName(activeAlbum),
                  name: ownerName
                }
              )
            : t("favoriteBinders")
        }
        className="yk-profile-favorite-binder-modal"
      >
        {selected && (
          <BinderContents
            key={binderIdentity(selected)}
            ownerId={ownerId}
            album={
              albums.find(
                item => binderIdentity(item) === binderIdentity(selected)
              ) ?? selected
            }
            loadCards={loadCards}
            canEditCover={canEditCover}
            onCardSelect={setSelectedCard}
          />
        )}
      </Modal>
      {selectedCard && (
        <CatalogueCardModal
          selected={selectedCard}
          onClose={() => setSelectedCard(null)}
        />
      )}
    </section>
  );
}
