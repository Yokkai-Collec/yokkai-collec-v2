"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { PrestigeEmblem } from "@/components/prestige-emblem";
import { YokaiCard } from "@/components/yokai-card";
import { AUTH_BINDER_CARDS } from "@/lib/auth/binder-preview-cards";
import {
  AUTH_EVOLUTION_CARDS,
  AUTH_SHOWCASE_CARDS
} from "@/lib/auth/showcase-cards";
import { Button, Modal } from "@/components/ui";
import "@/styles/prestige-release-announcement.css";

const naruto = AUTH_BINDER_CARDS.find(card => card.name === "NARUTO UZUMAKI")!;
const gogeta = AUTH_EVOLUTION_CARDS.find(card => card.name === "GOGETA")!;
const luffy = AUTH_SHOWCASE_CARDS.find(
  card => card.name === "MONKEY D. LUFFY"
)!;
const stages = [
  [1, "first", naruto, "master_naruto"],
  [2, "elite", gogeta, "master_dragon_ball"],
  [3, "master", luffy, "master_one_piece"]
] as const;
const questions = [
  "launch",
  "eligibility",
  "shiny",
  "ranking",
  "trade"
] as const;

export function PrestigeReleaseAnnouncement({
  open,
  onClose
}: {
  open: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("binderReleaseAnnouncement.prestige");
  const titleName = useTranslations("playerTitles.names");
  if (!open) return null;
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("title")}
      hideTitle
      className="yk-prestige-release"
    >
      <p className="yk-pr-kicker">
        <span aria-hidden="true">✦</span>
        {t("update")}
      </p>
      <div className="yk-pr-content">
        <header>
          <h2 aria-hidden="true">{t("title")}</h2>
          <p>{t("intro")}</p>
        </header>
        <ol className="yk-pr-stages">
          {stages.map(([stage, key, card]) => (
            <li key={key} data-stage={stage}>
              <YokaiCard
                name={card.name}
                anime={card.anime}
                category={card.category}
                rarity={card.rarity}
                image={card.image}
                imageSizes="158px"
                imageLoading="eager"
                prestige
                prestigeStage={stage}
                isEvolved={stage >= 2}
                shiny={stage === 2}
                masterCard={
                  stage === 3
                    ? { cardId: card.id, frame: "solstice" }
                    : undefined
                }
              />
              <div>
                <h3>
                  <PrestigeEmblem stage={stage} />
                  {t(`${key}.title`)}
                </h3>
                <strong>{t(`${key}.goal`)}</strong>
                <p className="yk-pr-reward">{t(`${key}.reward`)}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="yk-pr-choice">{t("choices")}</p>
        <section className="yk-pr-titles">
          <h3>{t("titles")}</h3>
          <p>{t("equip")}</p>
          <dl>
            {stages.map(([, , card, key]) => (
              <div key={key}>
                <dt>{card.anime}</dt>
                <dd>{titleName(key)}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="yk-pr-bonus">
          <h3>
            <span aria-hidden="true" className="yk-karas-gem" />
            {t("karas")}
          </h3>
          <p>{t("payments", { title: titleName("prestige_pioneer") })}</p>
        </section>
        <div className="yk-pr-faq">
          {questions.map(key => (
            <details
              key={key}
              onToggle={event => {
                const details = event.currentTarget;
                if (details.open) details.scrollIntoView({ block: "nearest" });
              }}
            >
              <summary>{t(`${key}.question`)}</summary>
              <p>{t(`${key}.answer`)}</p>
            </details>
          ))}
        </div>
      </div>
      <footer>
        <Button variant="secondary" onClick={onClose}>
          {t("dismiss")}
        </Button>
        <Link
          href="/collection?view=binders"
          onClick={onClose}
          className="yk-button yk-button-primary"
        >
          {t("open")} <span aria-hidden="true">→</span>
        </Link>
      </footer>
    </Modal>
  );
}
