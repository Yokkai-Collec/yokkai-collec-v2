"use client";

import { useFormatter, useTranslations } from "next-intl";

export function PackReserveGauge({
  value,
  maximum,
  label,
  variant = "regular",
  bonus = 0,
  proMaximum
}: {
  value: number;
  maximum: number;
  label: string;
  variant?: "regular" | "decision";
  bonus?: number;
  proMaximum?: number;
}) {
  const format = useFormatter();
  const t = useTranslations("packs");
  const count = Math.min(maximum, Math.max(0, value));
  const scaleMaximum = proMaximum ?? maximum;
  const description = t("reserveDescription", { count, maximum, bonus });

  return (
    <div className="yk-pack-reserve-row">
      <div className="yk-pack-reserve-gauge" data-variant={variant}>
        <meter
          className="yk-pack-reserve-meter"
          data-pro-locked={proMaximum ? true : undefined}
          min={0}
          max={scaleMaximum}
          value={count}
          aria-label={label}
          aria-valuetext={
            proMaximum
              ? `${description}. ${t("regularReservePro", { maximum: proMaximum })}`
              : description
          }
        />
        <strong aria-hidden="true">
          {format.number(count)}/{format.number(scaleMaximum)}
        </strong>
      </div>
      {bonus > 0 && (
        <span className="yk-pack-reserve-bonus" aria-hidden="true">
          {t("regularReserveBonus", { count: bonus })}
        </span>
      )}
    </div>
  );
}
