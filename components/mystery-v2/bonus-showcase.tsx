import { useTranslations } from "next-intl";
import { MysteryCardBack } from "@/components/event-scene";
import { MysteryCard } from "@/components/mystery-cards/reveal";
import { bonusGoals, specialThreshold } from "@/lib/ui/mystery-v2-rules";
import { Icon } from "./art";
import s from "./bonus-showcase.module.css";

export function CardPair({ special }: { special: boolean }) {
  return (
    <span
      className={s.cards}
      data-special={special || undefined}
      aria-hidden="true"
    >
      {["SSR", "LR"].map((rarity, position) => (
        <span key={rarity}>
          {special ? (
            // Only the unopened frame is visible. No portrait to download.
            <MysteryCard
              cardId={"bonus-" + rarity}
              card={{ rarity, name: "", anime: "", category: "", image: "" }}
              signature
              replay={0}
              progress={0}
              position={position}
              labels={{ zoom: "", unknown: "", noArt: "" }}
            />
          ) : (
            <MysteryCardBack />
          )}
        </span>
      ))}
    </span>
  );
}

export function BonusShowcase({
  count,
  showCards,
  showChoice
}: {
  count: number;
  showCards: () => void;
  showChoice: () => void;
}) {
  const t = useTranslations("mysteryV2");
  return (
    <div className={s.showcase}>
      {bonusGoals.map(goal => {
        const special = goal === specialThreshold;
        const unlocked = count >= goal;
        return (
          <button
            type="button"
            key={goal}
            className={s.bonus}
            data-special={special || undefined}
            data-unlocked={unlocked || undefined}
            aria-haspopup="dialog"
            title={t(special ? "guide.seeCards" : "details")}
            onClick={special ? showCards : showChoice}
          >
            <CardPair special={special} />
            <span className={s.content}>
              <span className={s.line}>
                <b>{t(special ? "specialGoal" : "goal75")}</b>
                <span className={s.status}>
                  <Icon name={unlocked ? "check" : "group"} size={16} />
                  {unlocked ? (
                    <>
                      <span className="sr-only">{t("unlocked")}</span>
                      {t("participants", { n: goal })}
                    </>
                  ) : (
                    <>
                      <span aria-hidden="true">
                        {t("bonusProgress", { count, goal })}
                      </span>
                      <span className="sr-only">
                        {t("progressTo", { count, goal })}
                      </span>
                    </>
                  )}
                </span>
              </span>
              <span className={s.track} aria-hidden="true">
                <span
                  style={{ width: Math.min(100, (100 * count) / goal) + "%" }}
                />
              </span>
            </span>
            <Icon name="right" size={17} />
          </button>
        );
      })}
    </div>
  );
}
