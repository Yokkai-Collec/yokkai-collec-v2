import { RankingRules } from "./leaderboard-layout";
import { useFormatter, useTranslations } from "next-intl";
import {
  LeaderboardRarityBadge,
  LeaderboardStatIcon
} from "./leaderboard-stats";
import {
  COLLECTION_SCORE_RULES,
  type CollectionLeaderboard
} from "@/lib/leaderboard/shared";
import css from "./collection-score.module.css";

function CardLabel({ rarity, variant }: { rarity: string; variant: string }) {
  return (
    <span className={css.label}>
      <LeaderboardRarityBadge rarity={rarity} />
      {variant === "shiny_infinity" && (
        <>
          <LeaderboardStatIcon kind="shiny" />
          <LeaderboardStatIcon kind="infinity" />
          <span>Shiny Infinity</span>
        </>
      )}
      {(variant === "infinity" || variant === "shiny") && (
        <>
          <LeaderboardStatIcon kind={variant} />
          {variant === "infinity" ? "Infinity" : "Shiny"}
        </>
      )}
    </span>
  );
}

export function ScorePanel({
  data,
  embedded
}: {
  data: CollectionLeaderboard;
  embedded: boolean;
}) {
  const t = useTranslations("socialUi");
  const s = useTranslations("socialUi.scoring");
  const { number } = useFormatter();
  const H = embedded ? "h3" : "h2";
  const mine = data.mine;
  if (!mine) return null;
  const unit = data.diamondPoints ?? 0;
  const count = mine.diamondCount ?? 0;
  const bonus = count * unit;
  return (
    <section className={css.panel} aria-label={t("yourScoreBreakdown")}>
      <div className={css.sum}>
        <div>
          <span>{s("base")}</span>
          <strong>{number(mine.score - bonus)}</strong>
        </div>
        {unit > 0 && (
          <div className={css.ice}>
            <span>
              <i className={css.gem} />
              {s("bonus")}
            </span>
            <strong>+{number(bonus)}</strong>
            <small>{s("active", { count })}</small>
          </div>
        )}
        <div>
          <span>{s("total")}</span>
          <strong>{number(mine.score)}</strong>
        </div>
      </div>
      <div className={css.box}>
        <H>{s("details")}</H>
        {mine.breakdown.length ? (
          <dl className={css.breakdown}>
            {mine.breakdown.map(row => (
              <div key={row.rarity + row.variant}>
                <dt>
                  <CardLabel rarity={row.rarity} variant={row.variant} />
                  <small>
                    {t("variants", { count: row.uniqueVariants })} ·{" "}
                    {t("copies", { count: row.copies })}
                    {row.duplicatePoints > 0 &&
                      " · " +
                        t("duplicatePoints", { count: row.duplicatePoints })}
                  </small>
                </dt>
                <dd>{number(row.points)}</dd>
                <div aria-hidden="true" className={css.track}>
                  <i
                    style={{
                      width: (100 * row.points) / Math.max(1, mine.score) + "%"
                    }}
                  />
                </div>
              </div>
            ))}
            {bonus > 0 && (
              <div className={css.ice}>
                <dt>
                  <span className={css.label}>
                    <i className={css.gem} />
                    {s("bonus")}
                  </span>
                  <small>
                    {number(count)} × {number(unit)}
                  </small>
                </dt>
                <dd>+{number(bonus)}</dd>
                <div aria-hidden="true" className={css.track}>
                  <i style={{ width: (100 * bonus) / mine.score + "%" }} />
                </div>
              </div>
            )}
          </dl>
        ) : (
          <p>{t("yourScoreBreakdownWillAppearAfterYou")}</p>
        )}
      </div>
    </section>
  );
}

export function ScoreRules({
  unit,
  embedded
}: {
  unit: number;
  embedded: boolean;
}) {
  const t = useTranslations("socialUi");
  const s = useTranslations("socialUi.scoring");
  const { number } = useFormatter();
  const infinity = COLLECTION_SCORE_RULES.find(
    r => r.label === "LR Infinity"
  )!.points;
  return (
    <RankingRules
      embedded={embedded}
      id="collection-score-rules"
      label={t("howScoringWorks")}
      title={s("rules")}
    >
      <p>{t("pointsForTheFirstCopyOfEach")}</p>
      {[false, true].map(special => (
        <dl
          key={String(special)}
          className={special ? css.variants : css.base}
          aria-label={special ? s("special") : s("standard")}
        >
          {COLLECTION_SCORE_RULES.filter(
            r =>
              (r.kind === "infinity" ||
                r.kind === "shiny" ||
                r.kind === "shiny_infinity") === special
          ).map(r => (
            <div key={r.label} data-tone={r.kind}>
              <dt>
                <CardLabel rarity={r.label.split(" ")[0]} variant={r.kind} />
              </dt>
              <dd>{number(r.points)}</dd>
            </div>
          ))}
        </dl>
      ))}
      {unit > 0 && (
        <details className={css.feature}>
          <summary>
            <i className={css.gem} />
            {s("bonus")}
            <strong>+{s("points", { value: unit })}</strong>
          </summary>
          <p>{s("rule")}</p>
          <p>
            {s("example")}
            <br />
            {number(infinity)} + {number(unit)} ={" "}
            <b>{number(infinity + unit)}</b>
          </p>
        </details>
      )}
      <h4>{s("more")}</h4>
      <dl className={css.copies}>
        {(["first", "next", "last"] as const).map((key, i) => (
          <div key={key}>
            <dt>{s(key)}</dt>
            <dd>{number([1, 0.2, 0][i], { style: "percent" })}</dd>
          </div>
        ))}
      </dl>
      <details>
        <summary>{t("duplicatesEvolution")}</summary>
        <p>
          {s("variants")} {t("forExampleFiveCopiesOfTheSame")}
        </p>
        <p>{s("fusion")}</p>
        <p>{t("sRSSRAndLRTotalsIncludeEvery")}</p>
        <p>{t("infinityValuesReflectTheFusionCostPlus")}</p>
        <p>{t("evolvingIntoAVariantYouAlreadyOwn")}</p>
      </details>
      <details>
        <summary>{t("fairPlayPrivacy")}</summary>
        <p>{t("onlyCardsCurrentlyOwnedCountTradesAnd")}</p>
        <p>{t("noBonusesForKarasAccountAgeCustom")}</p>
      </details>
    </RankingRules>
  );
}
