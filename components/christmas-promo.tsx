import Image from "next/image";
import Link from "next/link";
import { useTranslations } from "next-intl";
import {
  CHRISTMAS_BOOSTER_FILTER,
  CHRISTMAS_BOOSTER_IMAGE
} from "@/lib/ui/booster-opening-document";
import "@/styles/christmas.css";

export function ChristmasPromo({ home = false }: { home?: boolean }) {
  const t = useTranslations("christmas");
  if (process.env.NEXT_PUBLIC_CHRISTMAS_PREVIEW !== "true") return null;
  return (
    <Link
      href={home ? "/boosters#christmas" : "/events/christmas"}
      className="yk-christmas-promo"
    >
      <div>
        <strong>{t("title")}</strong>
        <p>{t("description")}</p>
        <span className="yk-christmas-text-link">
          {t(home ? "packTitle" : "visit")} <span aria-hidden="true">↗</span>
        </span>
      </div>
      <Image
        src={CHRISTMAS_BOOSTER_IMAGE}
        style={{ filter: CHRISTMAS_BOOSTER_FILTER }}
        alt=""
        width={45}
        height={88}
        unoptimized
      />
    </Link>
  );
}
