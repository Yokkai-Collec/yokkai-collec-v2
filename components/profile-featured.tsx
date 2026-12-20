"use client";
import { formatLicenseName } from "@/lib/ui/license-name";
import { useCallback, useEffect, useState } from "react";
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
  const [binders, setBinders] = useState(() => [...initial.binderKeys]),
    [folders, setFolders] = useState(() => [...initial.folderIds]);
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
    binders?: PaniniAlbumPage;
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
          coverFrame: b.coverFrame,
          owned: b.owned,
          total: b.total
        }))
      : matchingFolders.slice((page - 1) * 24, page * 24).map(folder => ({
          key: folder.id,
          name: folder.name,
          image: folder.image,
          coverFrame: folder.coverFrame,
          owned: folder.owned,
          total: folder.total
        }));
  const selected = tab === "binder" ? binders : folders;
  const total =
    activeType === "binder"
      ? (current?.binders?.total ?? 0)
      : matchingFolders.length;
  function toggle(key: string) {
    const change = (previous: string[]) =>
      previous.includes(key)
        ? previous.filter(value => value !== key)
        : [...previous, key];
    if (tab === "binder") setBinders(change);
    else setFolders(change);
  }
  function moveSelected(key: string, direction: -1 | 1) {
    const change = (previous: string[]) => {
      const index = previous.indexOf(key);
      const nextIndex = index + direction;
      if (index < 0 || nextIndex < 0 || nextIndex >= previous.length)
        return previous;
      const next = [...previous];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    };
    if (tab === "binder") setBinders(change);
    else setFolders(change);
  }
  async function save() {
    setBusy(true);
    onSaving(true);
    setError(false);
    try {
      await setProfileFeaturedSelection(binders, folders);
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
          onSaved={id => {
            setFolders(previous =>
              previous.includes(id) ? previous : [...previous, id]
            );
            setTab("folder");
            returnToSelection();
            setRetry(n => n + 1);
          }}
        />
      </div>
    );
  return (
    <div className="yk-profile-highlight-picker">
      <div className="yk-profile-highlight-picker-scroll">
        <p className="yk-featured-hint">
          {t(creating ? "chooseLicenseHint" : "hint")}
        </p>
        {creating ? (
          <h3>{t("chooseLicenseTitle")}</h3>
        ) : (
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
                  count: kind === "binder" ? binders.length : folders.length
                })}
              </Button>
            ))}
          </div>
        )}
        {!creating && (
          <div className="yk-profile-highlight-create-actions">
            <Button
              variant="secondary"
              className="yk-profile-create-folder"
              disabled={busy || folders.length >= 100}
              onClick={() => {
                setCreating(true);
                setQuery("");
                setPage(1);
              }}
            >
              {t("createFolder")}
            </Button>
          </div>
        )}
        <section
          className="yk-profile-highlight-order"
          aria-labelledby="featured-order-title"
        >
          <div className="yk-profile-highlight-order-heading">
            <div>
              <h3 id="featured-order-title">{t("orderTitle")}</h3>
              <p>
                {t(tab === "binder" ? "bindersOrderHint" : "foldersOrderHint")}
              </p>
            </div>
            {selected.length > 0 && (
              <span>{t("orderCount", { count: selected.length })}</span>
            )}
          </div>
          {selected.length ? (
            <ol>
              {selected.map((key, index) => {
                const item =
                  options.find(option => option.key === key) ??
                  initial.items.find(
                    value =>
                      value.id === key &&
                      value.kind === (tab === "binder" ? "binder" : "folder")
                  );
                const rawName =
                  item && "license" in item
                    ? item.license
                    : (item?.name ?? key);
                const name =
                  tab === "binder" ? formatLicenseName(rawName) : rawName;
                return (
                  <li key={key}>
                    <span className="yk-profile-highlight-order-position">
                      {index + 1}
                    </span>
                    <span title={name}>{name}</span>
                    <div>
                      <button
                        type="button"
                        aria-label={t("moveUp", { name })}
                        disabled={busy || index === 0}
                        onClick={() => moveSelected(key, -1)}
                      >
                        ↑
                      </button>
                      <button
                        type="button"
                        aria-label={t("moveDown", { name })}
                        disabled={busy || index === selected.length - 1}
                        onClick={() => moveSelected(key, 1)}
                      >
                        ↓
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
          ) : (
            <p className="yk-profile-highlight-order-empty">
              {t("orderEmpty")}
            </p>
          )}
        </section>
        <input
          type="search"
          aria-label={t(creating ? "searchLicense" : "search")}
          placeholder={t(creating ? "searchLicense" : "search")}
          value={query}
          disabled={busy}
          onChange={e => {
            setQuery(e.target.value);
            setPage(1);
          }}
        />
        {!creating && (
          <div className="yk-profile-highlight-picker-tools">
            <span>{t("limit")}</span>
            <button
              disabled={busy || !selected.length}
              onClick={() => {
                if (tab === "binder") setBinders([]);
                else setFolders([]);
              }}
            >
              {t("clearTab")}
            </button>
          </div>
        )}
        {error && <p role="alert">{t("saveError")}</p>}
        {!current ? (
          <p role="status">{t("loading")}</p>
        ) : current.error ? (
          <div role="alert">
            <p>{t("loadError")}</p>
            <Button variant="secondary" onClick={() => setRetry(n => n + 1)}>
              {t("retry")}
            </Button>
          </div>
        ) : (
          <>
            {!options.length && (
              <p>{t(activeType === "folder" ? "noFolders" : "noBinders")}</p>
            )}
            <ul className="yk-profile-highlight-picker-grid">
              {options.map(option => (
                <li key={option.key}>
                  <button
                    type="button"
                    aria-pressed={
                      creating ? undefined : selected.includes(option.key)
                    }
                    className="yk-profile-highlight-picker-option"
                    disabled={
                      busy ||
                      (!creating &&
                        !selected.includes(option.key) &&
                        selected.length >= 100)
                    }
                    onClick={() => {
                      toggle(option.key);
                    }}
                  >
                    <BinderCover
                      image={option.image}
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
                      {creating
                        ? "→"
                        : selected.includes(option.key)
                          ? selected.indexOf(option.key) + 1
                          : "+"}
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
      <footer className="yk-profile-highlight-picker-footer">
        <span role="status">
          {t("selected", { count: binders.length + folders.length })}
        </span>
        <Button
          variant="secondary"
          disabled={busy}
          onClick={creating ? returnToSelection : onClose}
        >
          {t(creating ? "backSelection" : "cancel")}
        </Button>
        {!creating && (
          <Button disabled={busy} onClick={() => void save()}>
            {t(busy ? "saving" : "save")}
          </Button>
        )}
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
          <p>{t("subtitle")}</p>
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
