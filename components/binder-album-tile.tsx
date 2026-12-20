"use client";

import { useFormatter, useTranslations } from "next-intl";
import { BinderCover } from "@/components/binder-cover";
import type { PaniniAlbumProgress } from "@/lib/data/cards";
import { formatLicenseName } from "@/lib/ui/license-name";
import "@/styles/binder-discovery.css";

export function BinderAlbumTile({
  item,
  image,
  onOpen,
  openLabel,
  onFavorite,
  favoriteBusy = false
}: {
  item: PaniniAlbumProgress;
  image?: string;
  onOpen: () => void;
  openLabel?: string;
  onFavorite?: () => void;
  favoriteBusy?: boolean;
}) {
  const tc = useTranslations("collectionUi"),
    format = useFormatter();
  return (
    <li
      data-binder-key={item.binderKey ?? item.license}
      className={
        item.favorite
          ? "yk-panini-album-item is-favorite"
          : "yk-panini-album-item"
      }
    >
      <button
        type="button"
        className="yk-panini-album-open"
        onClick={onOpen}
        aria-label={
          openLabel ??
          tc("viewLicense", {
            license: formatLicenseName(item.license),
            owned: format.number(item.owned),
            total: format.number(item.total),
            count: item.total
          })
        }
      >
        <BinderCover
          image={image ?? item.image}
          frame={item.coverFrame}
          license={formatLicenseName(item.license)}
        />
        <span className="yk-panini-details">
          <strong data-long-title={Array.from(item.license).length > 32}>
            {formatLicenseName(item.license)}
          </strong>
          <span className="yk-panini-count">
            <span className="yk-panini-count-values">
              <b>{format.number(item.owned)}</b>
              <span className="yk-panini-count-separator">/</span>
              <span>{format.number(item.total)}</span>
            </span>
            <span className="yk-panini-count-label">
              {tc("countPluralOneCardOtherCards", { count: item.total })}
            </span>
          </span>
          <span className="yk-panini-progress">
            <i style={{ width: `${item.percent}%` }} />
          </span>
          <small>
            {item.percent}
            {tc("complete")}
            {item.prestigeStage && (
              <span className="yk-prestige-rank">
                {" "}
                · {tc(`prestige.rank${item.prestigeStage}`)}
              </span>
            )}
          </small>
        </span>
      </button>
      {onFavorite && (
        <button
          type="button"
          className="yk-panini-favorite"
          aria-label={tc("favoriteAria", {
            favorite: String(item.favorite),
            license: formatLicenseName(item.license)
          })}
          aria-pressed={item.favorite}
          disabled={favoriteBusy}
          onPointerDown={event => event.stopPropagation()}
          onClick={event => {
            event.stopPropagation();
            onFavorite();
          }}
        >
          <svg
            aria-hidden="true"
            width="19"
            height="19"
            viewBox="0 0 24 24"
            fill={item.favorite ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="m12 2.8 2.75 5.57 6.15.9-4.45 4.33 1.05 6.12L12 16.83l-5.5 2.89 1.05-6.12L3.1 9.27l6.15-.9L12 2.8Z" />
          </svg>
        </button>
      )}
    </li>
  );
}
