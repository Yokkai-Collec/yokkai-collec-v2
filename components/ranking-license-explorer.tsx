"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui";
import { RankingChoice } from "@/components/ranking-choice";
import { LicenseRankingChoice } from "@/components/license-ranking-choice";
import { getGameInfo, type PaniniAlbumProgress } from "@/lib/data/cards";
import ui from "./community-ranking.module.css";

const categoryKey = (category: string) => category;

export function RankingLicenseExplorer({
  userId,
  revision = 0,
  selected,
  onSelect
}: {
  userId: string;
  revision?: number;
  selected: PaniniAlbumProgress | null;
  onSelect: (binder: PaniniAlbumProgress | null) => void;
}) {
  const t = useTranslations("communityRanking"),
    common = useTranslations();
  const [category, setCategory] = useState("");
  const [categories, setCategories] = useState<string[]>([]);
  const [categoryError, setCategoryError] = useState(false);
  const [categoryRetry, setCategoryRetry] = useState(0);
  useEffect(() => {
    let active = true;
    void getGameInfo()
      .then(info => {
        if (active) {
          setCategories(
            [...new Set(info.categories)].sort((a, b) => a.localeCompare(b))
          );
          setCategoryError(false);
        }
      })
      .catch(() => {
        if (active) setCategoryError(true);
      });
    return () => {
      active = false;
    };
  }, [categoryRetry, userId]);

  return (
    <section
      className={ui.explorer}
      aria-label={t("chooseLicense")}
      data-filtered={category || undefined}
    >
      <LicenseRankingChoice
        key={category}
        category={category}
        selected={selected}
        revision={revision}
        onSelect={onSelect}
      />
      <span className="sr-only" id="ranking-category-label">
        {t("chooseCategory")}
      </span>
      <RankingChoice
        id="ranking-category-select"
        labelId="ranking-category-label"
        className={ui.category}
        items={["", ...categories]}
        selected={category}
        getKey={categoryKey}
        getLabel={value => value || t("allCategories")}
        placeholder={t("allCategories")}
        onSelect={next => {
          if (next === category) return;
          setCategory(next);
          if (selected) onSelect(null);
        }}
      />
      {categoryError && (
        <div role="alert">
          <p>{t("categoryFailed")}</p>
          <Button
            variant="secondary"
            onClick={() => setCategoryRetry(value => value + 1)}
          >
            {common("packs.tryAgain")}
          </Button>
        </div>
      )}
    </section>
  );
}
