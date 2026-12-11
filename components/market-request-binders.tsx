"use client";

import { useEffect, useId, useState } from "react";
import { useTranslations } from "next-intl";
import { BinderAlbumTile } from "@/components/binder-album-tile";
import { Button, Field, Pagination } from "@/components/ui";
import {
  getGameInfo,
  getPaniniAlbumsPage,
  setPaniniAlbumFavorite,
  type PaniniAlbumPage,
  type PaniniAlbumProgress
} from "@/lib/data/cards";
import { binderIdentity } from "@/lib/ui/binder-identity";
import { formatLicenseName } from "@/lib/ui/license-name";

export function RequestBinders({
  onChoose
}: {
  onChoose: (binder: PaniniAlbumProgress) => void;
}) {
  const t = useTranslations("marketRequests");
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const [query, setQuery] = useState(""),
    [category, setCategory] = useState("");
  const [categories, setCategories] = useState<string[]>([]);
  const [favorites, setFavorites] = useState(false),
    [page, setPage] = useState(1);
  const [result, setResult] = useState<PaniniAlbumPage>();
  const [loading, setLoading] = useState(true),
    [error, setError] = useState(false),
    [retry, setRetry] = useState(0);
  const id = useId();
  useEffect(() => {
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
  }, []);
  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      void getPaniniAlbumsPage({
        query,
        category,
        favoritesOnly: favorites,
        page,
        pageSize: 24
      })
        .then(
          value => {
            if (active) {
              setResult(value);
              setError(false);
            }
          },
          () => {
            if (active) setError(true);
          }
        )
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, category, favorites, page, retry]);
  function reset() {
    setPage(1);
    setLoading(true);
  }
  async function toggleFavorite(binder: PaniniAlbumProgress) {
    if (favoriteBusy) return;
    setFavoriteBusy(true);
    try {
      await setPaniniAlbumFavorite(binderIdentity(binder), !binder.favorite);
      reset();
      setRetry(value => value + 1);
    } catch {
      setError(true);
    } finally {
      setFavoriteBusy(false);
    }
  }
  return (
    <div className="yk-collection yk-request-binder-picker" id={id}>
      <p>{t("chooseBinder")}</p>
      <div className="yk-request-binder-filters">
        <Field
          type="search"
          label={t("searchBinders")}
          value={query}
          onChange={event => {
            setQuery(event.target.value);
            reset();
          }}
        />
        <label>
          <span className="yk-field-label">{t("binderCategory")}</span>
          <select
            className="yk-field-control"
            value={category}
            onChange={event => {
              setCategory(event.target.value);
              reset();
            }}
          >
            <option value="">{t("allCategories")}</option>
            {categories.map(value => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <label className="yk-request-missing-filter">
          <input
            type="checkbox"
            checked={favorites}
            onChange={event => {
              setFavorites(event.target.checked);
              reset();
            }}
          />
          {t("favoriteBinders")}
        </label>
      </div>
      {loading ? (
        <p role="status">{t("loadingBinders")}</p>
      ) : error ? (
        <div role="alert">
          <p>{t("errors.generic")}</p>
          <Button
            variant="secondary"
            onClick={() => {
              setLoading(true);
              setRetry(value => value + 1);
            }}
          >
            {t("retryBinders")}
          </Button>
        </div>
      ) : (
        <>
          <p role="status">{t("binderCount", { count: result?.total ?? 0 })}</p>
          <ul className="yk-panini-grid">
            {result?.items.map(binder => (
              <BinderAlbumTile
                key={binderIdentity(binder)}
                item={binder}
                onOpen={() => onChoose(binder)}
                openLabel={t("openBinder", {
                  name: formatLicenseName(binder.license)
                })}
                favoriteBusy={favoriteBusy}
                onFavorite={() => void toggleFavorite(binder)}
              />
            ))}
          </ul>
          {!result?.items.length && <p role="status">{t("noBinders")}</p>}
          <Pagination
            page={page}
            pageCount={Math.max(1, Math.ceil((result?.total ?? 0) / 24))}
            scrollTargetId={id}
            onPageChange={value => {
              setPage(value);
              setLoading(true);
            }}
          />
        </>
      )}
    </div>
  );
}
