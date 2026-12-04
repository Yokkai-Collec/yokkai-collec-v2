"use client";

import Link from "next/link";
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

  return (
    <div className="yk-pack-reserve-row">
      <div className="yk-pack-reserve-gauge" data-variant={variant}>
        <div className="yk-pack-reserve-track">
          <meter
            className="yk-pack-reserve-meter"
            min={0}
            max={maximum}
            value={count}
            aria-label={label}
            aria-valuetext={t("reserveDescription", {
              count,
              maximum,
              bonus
            })}
          />
          {proMaximum && (
            <Link href="/premium" className="yk-pack-reserve-pro">
              {t("regularReservePro", { maximum: proMaximum })}
            </Link>
          )}
        </div>
        <strong aria-hidden="true">
          {format.number(count)}/{format.number(maximum)}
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
