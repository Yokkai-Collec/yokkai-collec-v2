import CardExamples from "./guide-cards";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import {
  choiceThreshold,
  editions,
  frequencies,
  allTiers,
  specialThreshold,
  type Edition
} from "@/lib/ui/mystery-v2-rules";
import { Icon } from "./art";
import { Dialog } from "./ui";
import s from "./guide.module.css";

export type GuideTopic = "rules" | "details" | "special" | "double";

export function isGuideTopic(value?: string): value is GuideTopic {
  return (
    value === "rules" ||
    value === "details" ||
    value === "special" ||
    value === "double"
  );
}

export function GuideButton({ open }: { open: () => void }) {
  const t = useTranslations("mysteryV2.guide");
  return (
    <button
      className={s.launch}
      type="button"
      onClick={open}
      aria-haspopup="dialog"
    >
      <Icon name="info" size={19} />
      <span>{t("title")}</span>
      <span>{t("short")}</span>
    </button>
  );
}

function Editions({ edition }: { edition?: Edition }) {
  const t = useTranslations("mysteryV2");
  const fmt = useFormatter();
  const percent = (n: number) =>
    fmt.number(n / 100, { style: "percent", maximumFractionDigits: 2 });
  return (
    <>
      <p>{t("guide.draw")}</p>
      <ul className={s.editions}>
        {editions.map(kind => (
          <li
            key={kind}
            data-edition={kind}
            aria-current={edition === kind ? "true" : undefined}
          >
            <div className={s.editionName}>
              {t(kind)}
              {edition === kind && (
                <span>
                  <Icon name="check" size={13} />
                  {t("guide.current")}
                </span>
              )}
            </div>
            <b>{percent(frequencies[kind])}</b>
            <div className={s.odds}>
              <span>
                {kind === "legendary"
                  ? t("guaranteed")
                  : t("minimum", { rarity: kind === "classic" ? "R" : "SR" })}
              </span>
              {kind === "legendary"
                ? t("guide.shinyPossible")
                : t("guide.lrRange", {
                    start: percent(allTiers[0][kind]),
                    end: percent(allTiers[allTiers.length - 1][kind])
                  })}
            </div>
          </li>
        ))}
      </ul>
      <section className={s.feature} data-guide="special">
        <div className={s.headline}>
          <h3>
            <Icon name="diamond" size={22} />
            {t("specialGoal")}
          </h3>
          <span>
            <Icon name="group" size={15} />
            {t("participants", { n: specialThreshold })}
          </span>
        </div>
        <p>{t("guide.bonus")}</p>
        <CardExamples />
        <p>{t("guide.keepsake")}</p>
      </section>
    </>
  );
}

function MilestoneGuide({
  count,
  showCards
}: {
  count: number;
  showCards: () => void;
}) {
  const t = useTranslations("mysteryV2");
  const fmt = useFormatter();
  const active = allTiers.filter(tier => tier.players <= count).at(-1);
  return (
    <>
      <div className={s.headline}>
        <h3>{t("lr")}</h3>
        <span>
          <Icon name="group" size={15} />
          {t("participants", { n: count })}
        </span>
      </div>
      <p>
        {t("progress")} {t("lrTiers")} {t("guide.legendary")}
      </p>
      <table className={s.rates}>
        <thead>
          <tr>
            <th scope="col">{t("guide.players")}</th>
            <th scope="col">{t("classic")}</th>
            <th scope="col">{t("premium")}</th>
          </tr>
        </thead>
        <tbody>
          {allTiers.map(tier => (
            <tr
              key={tier.players}
              aria-current={active === tier ? "step" : undefined}
            >
              <th scope="row">
                {tier.players || t("guide.base")}{" "}
                {active === tier && <Icon name="check" size={14} />}
              </th>
              {(["classic", "premium"] as const).map(kind => (
                <td key={kind}>
                  {fmt.number(tier[kind] / 100, {
                    style: "percent",
                    maximumFractionDigits: 2
                  })}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <section className={s.reward}>
        <Icon name="bolt" size={23} />
        <div>
          <h3>
            {t("classic")} · {t("secondWind")}
          </h3>
          <p>{t("ssrRule")}</p>
          <p>
            {t("windRules")} {t("windTiers")}
          </p>
        </div>
      </section>
      <section className={s.reward}>
        <Icon name="diamond" size={23} />
        <div>
          <h3>{t("premium")}</h3>
          <p>{t("premiumRates")}</p>
        </div>
      </section>
      <section className={s.reward} data-guide="double">
        <Icon name="cards" size={23} />
        <div>
          <h3>
            {t("participants", { n: choiceThreshold })} · {t("goal75")}
          </h3>
          <p>
            {t("guide.twins")} {t("choiceRules")}
          </p>
        </div>
      </section>
      <section className={s.reward}>
        <Icon name="diamond" size={23} />
        <div>
          <h3>
            {t("participants", { n: specialThreshold })} · {t("specialGoal")}
          </h3>
          <p>{t("specialRule")}</p>
          <button type="button" onClick={showCards}>
            {t("guide.seeCards")} <Icon name="arrow" />
          </button>
        </div>
      </section>
      <h3>{t("pity")}</h3>
      <p>
        {t("shinyRule")} {t("legendaryOdds")}
      </p>
    </>
  );
}

function HowToPlay() {
  const t = useTranslations("mysteryV2");
  return (
    <>
      <h3>{t("guide.timeline")}</h3>
      <ol className={s.timeline}>
        {(["gavel", "layers", "book", "lock", "spark"] as const).map(
          (icon, i) => (
            <li key={icon}>
              <Icon name={icon} size={22} />
              <b>{t("guide.time" + i)}</b>
              {t(
                [
                  "guide.opening",
                  "category",
                  "license",
                  "guide.lock",
                  "guide.reveal"
                ][i]
              )}
            </li>
          )
        )}
      </ol>
      <p>{t("guide.secret")}</p>
      <section className={s.reward}>
        <Icon name="chat" size={22} />
        <div>
          <h3>{t("guide.join")}</h3>
          <p>
            {t("verificationRule")} {t("guide.chat")}
          </p>
        </div>
      </section>
      <section className={s.reward}>
        <Icon name="gavel" size={22} />
        <div>
          <h3>{t("guide.bids")}</h3>
          <p>
            {t("guide.raise")} {t("rules1")}
          </p>
        </div>
      </section>
      <section className={s.reward}>
        <Icon name="flame" size={22} />
        <div>
          <h3>{t("finale.sudden")}</h3>
          <p>{t("guide.overtime")}</p>
        </div>
      </section>
      <section className={s.reward}>
        <Icon name="crown" size={22} />
        <div>
          <h3>{t("guide.winner")}</h3>
          <p>
            {t("guide.result")} {t("choiceRules")}
          </p>
        </div>
      </section>
    </>
  );
}

const sections = { editions: "rules", tiers: "details", play: "play" } as const;
export function AuctionGuide({
  edition,
  count,
  initialTopic,
  close
}: {
  edition?: Edition;
  count: number;
  initialTopic: GuideTopic;
  close: () => void;
}) {
  const t = useTranslations("mysteryV2.guide");
  const [topic, select] = useState<GuideTopic | "play">(initialTopic);
  const section =
    topic === "play"
      ? "play"
      : topic === "details" || topic === "double"
        ? "tiers"
        : "editions";
  const content = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (topic === "special" || topic === "double") {
      content.current
        ?.querySelector('[data-guide="' + topic + '"]')
        ?.scrollIntoView({ block: "start" });
    }
  }, [topic]);
  return (
    <Dialog title={t("title")} close={close} className={s.dialog}>
      <div className={s.nav} role="group" aria-label={t("title")}>
        {(Object.keys(sections) as (keyof typeof sections)[]).map(key => (
          <button
            key={key}
            type="button"
            aria-pressed={section === key}
            onClick={() => select(sections[key])}
          >
            {t(key)}
          </button>
        ))}
      </div>
      <div
        key={topic}
        ref={content}
        className={s.content}
        role="region"
        aria-label={t(section)}
        tabIndex={0}
      >
        {section === "editions" && <Editions edition={edition} />}
        {section === "tiers" && (
          <MilestoneGuide count={count} showCards={() => select("special")} />
        )}
        {section === "play" && <HowToPlay />}
      </div>
    </Dialog>
  );
}
