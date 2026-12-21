"use client";
import { formatLicenseName } from "@/lib/ui/license-name";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { BinderCover } from "@/components/binder-cover";
import { Button, Modal, Pagination } from "@/components/ui";
import { ProfilePrivate } from "@/components/profile-private";
import { ProfileFavoriteBinders } from "@/components/profile-favorite-binders";
import { FolderEditor } from "@/components/license-folders";
import { getPaniniAlbumsPage, type PaniniAlbumPage } from "@/lib/data/cards";
import {
  getLicenseFolders,
  getLicenseFolderCards,
  type LicenseFolder
} from "@/lib/data/license-folders";
import {
  getProfileFeaturedItems,
  setProfileFeaturedSelection,
  type FeaturedItem,
  type FeaturedSelection
} from "@/lib/data/profile-featured";
import {
  getFriendPaniniAlbumCardsPage,
  type Profile
} from "@/lib/data/profile";
import "@/styles/profile-featured.css";

function FeaturedPicker({
  initial,
  onSaved,
  onClose,
  onSaving
}: {
  initial: FeaturedSelection;
  onSaved: () => void;
  onClose: () => void;
  onSaving: (saving: boolean) => void;
}) {
  const t = useTranslations("profileFeatured");
  const ui = useTranslations("profileUi");
  const [selected, setSelected] = useState<FeaturedItem[]>(initial.items);
  const orderList = useRef<HTMLOListElement>(null);
  const [choosingPosition, setChoosingPosition] = useState<string>();
  const [dragging, setDragging] = useState<number | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const folderCount = selected.filter(item => item.kind === "folder").length;
  const binderCount = selected.length - folderCount;
  const [tab, setTab] = useState<"binder" | "folder">("binder"),
    [query, setQuery] = useState(""),
    [page, setPage] = useState(1),
    [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(false);
  const [creating, setCreating] = useState(false);
  const activeType = creating ? "binder" : tab;
  const requestKey = JSON.stringify([activeType, query, page, retry, creating]);
  const [result, setResult] = useState<{
    key: string;
    binders?: Omit<PaniniAlbumPage, "items"> & {
      items: (PaniniAlbumPage["items"][number] & {
        fallbackImage?: string | null;
      })[];
    };
    folders?: LicenseFolder[];
    error?: boolean;
  }>();
  const current = result?.key === requestKey ? result : undefined;
  useEffect(() => {
    if (creating) return;
    let active = true;
    const timer = setTimeout(() => {
      void (
        activeType === "binder"
          ? getPaniniAlbumsPage({ query, page, pageSize: 24 }).then(
              binders => ({ binders })
            )
          : getLicenseFolders().then(folders => ({ folders }))
      ).then(
        data => {
          if (active) setResult({ key: requestKey, ...data });
        },
        () => {
          if (active) setResult({ key: requestKey, error: true });
        }
      );
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [activeType, query, page, retry, requestKey, creating]);
  const matchingFolders =
    current?.folders?.filter(folder =>
      folder.name.toLocaleLowerCase().includes(query.toLocaleLowerCase())
    ) ?? [];
  const options =
    activeType === "binder"
      ? (current?.binders?.items ?? []).map(b => ({
          key: b.binderKey ?? b.license,
          name: b.license,
          image: b.image,
          fallbackImage: b.fallbackImage,
          coverFrame: b.coverFrame,
          owned: b.owned,
          total: b.total
        }))
      : matchingFolders.slice((page - 1) * 24, page * 24).map(folder => ({
          key: folder.id,
          name: folder.name,
          image: folder.image,
          fallbackImage: folder.fallbackImage,
          coverFrame: folder.coverFrame,
          owned: folder.owned,
          total: folder.total
        }));
  const positions = new Map(
    selected.flatMap((item, i) =>
      item.kind === tab ? [[item.id, i + 1] as const] : []
    )
  );
  const total =
    activeType === "binder"
      ? (current?.binders?.total ?? 0)
      : matchingFolders.length;
  function remove(item: FeaturedItem) {
    setSelected(previous => previous.filter(value => value !== item));
  }
  function move(from: number, to: number) {
    if (busy || from === to || to < 0 || to >= selected.length) return;
    const updated = [...selected];
    updated.splice(to, 0, ...updated.splice(from, 1));
    setSelected(updated);
    requestAnimationFrame(() =>
      orderList.current?.children[to]?.scrollIntoView({ block: "nearest" })
    );
  }
  async function save() {
    setBusy(true);
    onSaving(true);
    setError(false);
    try {
      await setProfileFeaturedSelection(selected);
      onSaved();
    } catch {
      setError(true);
      setBusy(false);
    } finally {
      onSaving(false);
    }
  }
  function returnToSelection() {
    setCreating(false);
    setQuery("");
    setPage(1);
  }
  if (creating)
    return (
      <div className="yk-profile-highlight-create">
        <FolderEditor
          binderKey={null}
          showFeaturedOption={false}
          description={t("creationHint")}
          onSavingChange={saving => {
            setBusy(saving);
            onSaving(saving);
          }}
          onClose={returnToSelection}
          onSaved={(id, name) => {
            setSelected(previous => [
              ...previous,
              { id, kind: "folder", license: name }
            ]);
            setTab("folder");
            returnToSelection();
            setRetry(n => n + 1);
          }}
        />
      </div>
    );
  return (
    <div className="yk-profile-highlight-picker">
      <div className="yk-profile-highlight-columns">
        <section
          className="yk-profile-highlight-order"
          aria-labelledby="featured-order-title"
        >
          <div className="yk-profile-highlight-order-heading">
            <h3 id="featured-order-title">{t("orderTitle")}</h3>
            <span aria-live="polite">
              {t("orderCount", { count: selected.length })}
            </span>
          </div>
          <p>{t(selected.length ? "orderHint" : "orderEmpty")}</p>
          <ol ref={orderList}>
            {selected.map((item, index) => {
              const rowKey = item.kind + ":" + item.id;
              const name =
                item.kind === "folder"
                  ? item.license
                  : formatLicenseName(item.license);
              return (
                <li
                  key={rowKey}
                  draggable={!busy}
                  data-dragging={dragging === index || undefined}
                  data-drop={
                    dragging !== null && target === index && dragging !== index
                      ? dragging < index
                        ? "after"
                        : "before"
                      : undefined
                  }
                  onDragStart={event => {
                    event.dataTransfer.effectAllowed = "move";
                    event.dataTransfer.setData("text/plain", name);
                    setDragging(index);
                  }}
                  onDragOver={event => {
                    if (dragging === null) return;
                    event.preventDefault();
                    setTarget(index);
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setTarget(null);
                  }}
                  onDrop={event => {
                    event.preventDefault();
                    if (dragging !== null) move(dragging, index);
                    setDragging(null);
                    setTarget(null);
                  }}
                >
                  <span className="yk-profile-grip" aria-hidden="true" />
                  <select
                    aria-label={t("position", { name })}
                    disabled={busy}
                    value={index + 1}
                    onPointerDown={() => setChoosingPosition(rowKey)}
                    onFocus={() => setChoosingPosition(rowKey)}
                    onBlur={() => setChoosingPosition(undefined)}
                    onChange={event =>
                      move(index, Number(event.target.value) - 1)
                    }
                  >
                    {/* Only mount the full list for the active control (up to 200 rows). */}
                    {choosingPosition === rowKey ? (
                      selected.map((_, i) => (
                        <option key={i} value={i + 1}>
                          {i + 1}
                        </option>
                      ))
                    ) : (
                      <option value={index + 1}>{index + 1}</option>
                    )}
                  </select>
                  <span className="yk-profile-order-label">
                    <small data-kind={item.kind}>
                      {ui(
                        item.kind === "folder"
                          ? "featuredKindFolder"
                          : "featuredKindBinder"
                      )}
                    </small>
                    {name}
                  </span>
                  <div>
                    <button
                      type="button"
                      aria-label={t("moveUp", { name })}
                      disabled={busy || index === 0}
                      onClick={() => move(index, index - 1)}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      aria-label={t("moveDown", { name })}
                      disabled={busy || index === selected.length - 1}
                      onClick={() => move(index, index + 1)}
                    >
                      ↓
                    </button>
                    <button
                      type="button"
                      aria-label={t("remove", { name })}
                      disabled={busy}
                      onClick={() => remove(item)}
                    >
                      ×
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
        <div className="yk-profile-highlight-picker-scroll">
          <div
            className="yk-profile-highlight-picker-tabs"
            role="group"
            aria-label={t("type")}
          >
            {(["binder", "folder"] as const).map(kind => (
              <Button
                key={kind}
                variant="secondary"
                aria-pressed={tab === kind}
                disabled={busy}
                onClick={() => {
                  setTab(kind);
                  setPage(1);
                  setQuery("");
                }}
              >
                {t(kind === "binder" ? "bindersTab" : "foldersTab", {
                  count: kind === "binder" ? binderCount : folderCount
                })}
              </Button>
            ))}
          </div>
          {tab === "folder" && (
            <Button
              variant="secondary"
              className="yk-profile-create-folder"
              disabled={busy || folderCount >= 100}
              onClick={() => {
                setCreating(true);
                setQuery("");
                setPage(1);
              }}
            >
              {t("createFolder")}
            </Button>
          )}
          <input
            type="search"
            aria-label={t("search")}
            placeholder={t("search")}
            value={query}
            disabled={busy}
            onChange={e => {
              setQuery(e.target.value);
              setPage(1);
            }}
          />
          <div className="yk-profile-highlight-picker-tools">
            <span>{t("limit")}</span>
            <button
              type="button"
              disabled={busy || !positions.size}
              onClick={() =>
                setSelected(previous =>
                  previous.filter(item => item.kind !== tab)
                )
              }
            >
              {t("clearTab")}
            </button>
          </div>
          <div className="yk-profile-highlight-results">
            {!current ? (
              <p role="status">{t("loading")}</p>
            ) : current.error ? (
              <div role="alert">
                <p>{t("loadError")}</p>
                <Button
                  variant="secondary"
                  onClick={() => setRetry(n => n + 1)}
                >
                  {t("retry")}
                </Button>
              </div>
            ) : (
              <>
                {!options.length && (
                  <p>
                    {t(activeType === "folder" ? "noFolders" : "noBinders")}
                  </p>
                )}
                <ul className="yk-profile-highlight-picker-grid">
                  {options.map(option => (
                    <li key={option.key}>
                      <button
                        type="button"
                        aria-pressed={positions.has(option.key)}
                        className="yk-profile-highlight-picker-option"
                        disabled={
                          busy ||
                          (!positions.has(option.key) && positions.size >= 100)
                        }
                        onClick={() => {
                          const position = positions.get(option.key);
                          if (position) remove(selected[position - 1]);
                          else
                            setSelected(previous => [
                              ...previous,
                              {
                                id: option.key,
                                license: option.name,
                                kind: tab
                              }
                            ]);
                        }}
                      >
                        <BinderCover
                          image={option.image}
                          fallbackImage={option.fallbackImage}
                          frame={option.coverFrame}
                          license={option.name}
                        />
                        <span>
                          <strong>
                            {tab === "binder"
                              ? formatLicenseName(option.name)
                              : option.name}
                          </strong>
                          <small>
                            {t("progress", {
                              owned: option.owned,
                              total: option.total
                            })}
                          </small>
                        </span>
                        <span aria-hidden="true">
                          {positions.get(option.key) ?? "+"}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
                <Pagination
                  page={page}
                  pageCount={Math.max(1, Math.ceil(total / 24))}
                  onPageChange={setPage}
                />
              </>
            )}
          </div>
        </div>
      </div>
      <footer className="yk-profile-highlight-picker-footer">
        {error ? (
          <span role="alert">{t("saveError")}</span>
        ) : (
          <span>{t("hint")}</span>
        )}
        <Button variant="secondary" disabled={busy} onClick={onClose}>
          {t("cancel")}
        </Button>
        <Button disabled={busy} onClick={() => void save()}>
          {t(busy ? "saving" : "save")}
        </Button>
      </footer>
    </div>
  );
}

export function ProfileFeaturedCollection({
  profile,
  isMe,
  loadItems = getProfileFeaturedItems,
  loadCards = getFriendPaniniAlbumCardsPage
}: {
  profile: Profile;
  isMe: boolean;
  loadItems?: typeof getProfileFeaturedItems;
  loadCards?: typeof getFriendPaniniAlbumCardsPage;
}) {
  const t = useTranslations("profileFeatured");
  const [result, setResult] = useState<{
      owner: string;
      data?: FeaturedSelection;
      error?: boolean;
    }>(),
    [refresh, setRefresh] = useState(0);
  const [open, setOpen] = useState(false),
    [busy, setBusy] = useState(false),
    [saved, setSaved] = useState(false);
  const current = result?.owner === profile.id ? result : undefined;
  useEffect(() => {
    const refreshCovers = () => setRefresh(n => n + 1);
    window.addEventListener("yokkai:collection-cover-updated", refreshCovers);
    window.addEventListener("yokkai:folders-updated", refreshCovers);
    return () => {
      window.removeEventListener(
        "yokkai:collection-cover-updated",
        refreshCovers
      );
      window.removeEventListener("yokkai:folders-updated", refreshCovers);
    };
  }, []);
  useEffect(() => {
    if (!saved) return;
    const timer = setTimeout(() => setSaved(false), 4000);
    return () => clearTimeout(timer);
  }, [saved]);
  useEffect(() => {
    if (!profile.canViewCollection) return;
    let active = true;
    void loadItems(profile.id).then(
      data => {
        if (active) setResult({ owner: profile.id, data });
      },
      () => {
        if (active) setResult({ owner: profile.id, error: true });
      }
    );
    return () => {
      active = false;
    };
  }, [profile.id, profile.canViewCollection, refresh, loadItems]);
  const mixedLoader = useCallback<typeof getFriendPaniniAlbumCardsPage>(
    (owner, options) =>
      options.license.startsWith("folder:")
        ? getLicenseFolderCards(
            options.license.slice(7),
            options.page,
            options.ownedOnly
          )
        : loadCards(owner, options),
    [loadCards]
  );
  if (!profile.canViewCollection) return <ProfilePrivate />;
  return (
    <div className="yk-profile-surface yk-profile-featured-collection">
      <header className="yk-profile-section-heading yk-profile-featured-heading">
        <div>
          <h2>{t("title")}</h2>
          {current?.data && (
            <p>
              {t("subtitle", {
                binders: current.data.binderKeys.length,
                folders: current.data.folderIds.length
              })}
            </p>
          )}
        </div>
        {isMe && (
          <div className="yk-profile-featured-actions">
            {saved && (
              <span
                className="yk-profile-featured-saved"
                role="status"
                aria-label={t("saved")}
              >
                <span aria-hidden="true">✓</span>
                {t("savedShort")}
              </span>
            )}
            <Button
              variant="secondary"
              aria-label={t("choose")}
              disabled={!current?.data}
              onClick={() => {
                setOpen(true);
                setSaved(false);
              }}
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M3 7h3m5 0h10M3 17h10m5 0h3" />
                <circle cx="8.5" cy="7" r="2.5" />
                <circle cx="15.5" cy="17" r="2.5" />
              </svg>
              {t("customize")}
            </Button>
          </div>
        )}
      </header>
      {!current ? (
        <p role="status">{t("loading")}</p>
      ) : current.error ? (
        <div role="alert">
          <p>{t("loadError")}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setResult(undefined);
              setRefresh(n => n + 1);
            }}
          >
            {t("retry")}
          </Button>
        </div>
      ) : current.data?.items.length ? (
        <ProfileFavoriteBinders
          key={profile.id}
          ownerId={profile.id}
          ownerName={profile.pseudo}
          albums={current.data.items}
          loadCards={mixedLoader}
          mixedMode
          canEditCover={isMe}
        />
      ) : (
        <div className="yk-profile-surface yk-profile-completion-empty">
          <span aria-hidden="true">☆</span>
          <h3>{t("empty")}</h3>
          <p>{t(isMe ? "emptyOwner" : "emptyVisitor")}</p>
        </div>
      )}
      <Modal
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        title={t("pickerTitle")}
        className="yk-profile-featured-picker-modal"
      >
        {open && current?.data && (
          <FeaturedPicker
            initial={current.data}
            onClose={() => setOpen(false)}
            onSaving={setBusy}
            onSaved={() => {
              setOpen(false);
              setSaved(true);
              setResult(undefined);
              setRefresh(n => n + 1);
            }}
          />
        )}
      </Modal>
    </div>
  );
}
