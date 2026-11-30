"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { acknowledgeShopRelease } from "@/app/shop-release-announcement/actions";
import { Button, Modal } from "@/components/ui";
import { SHOP_RELEASE_ID } from "@/lib/ui/shop-release-announcement";
import "@/styles/packs-market-announcement.css";
import "@/styles/shop-release-announcement.css";

const seenInTab = new Set<string>();

export function ShopReleaseNotice({
  enabled,
  userId
}: {
  enabled: boolean;
  userId: string;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const key = `yokkai:announcement:${SHOP_RELEASE_ID}:${userId}`;
    let timer: ReturnType<typeof setTimeout>;

    function show() {
      if (seenInTab.has(key)) return;
      try {
        if (localStorage.getItem(key)) return;
      } catch {}
      if (document.hidden || document.querySelector("dialog[open]")) {
        timer = setTimeout(show, 500);
        return;
      }

      seenInTab.add(key);
      try {
        localStorage.setItem(key, "1");
      } catch {}
      setOpen(true);
      void acknowledgeShopRelease().catch(() => undefined);
    }

    timer = setTimeout(show, 1100);
    return () => clearTimeout(timer);
  }, [enabled, userId]);

  return <ShopReleaseAnnouncement open={open} onClose={() => setOpen(false)} />;
}

function ShopReleaseAnnouncement({
  open,
  onClose
}: {
  open: boolean;
  onClose: () => void;
}) {
  const t = useTranslations("shopReleaseAnnouncement");

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t("title")}
      hideTitle
      className="yk-packs-market-announcement yk-shop-release-announcement"
    >
      <header className="yk-packs-market-hero">
        <div>
          <p className="yk-packs-market-label">{t("update")}</p>
          <h2 aria-hidden="true">{t("title")}</h2>
        </div>
        <Image
          src="/assets/card-backs/midnight-sakura.webp"
          alt=""
          width={220}
          height={308}
          unoptimized
        />
      </header>
      <div className="yk-packs-market-topics">
        <section className="yk-packs-market-topic">
          <h3>{t("effectsTitle")}</h3>
          <p>{t("effectsBody")}</p>
        </section>
        <section className="yk-packs-market-topic">
          <h3>{t("collectionTitle")}</h3>
          <p>{t("collectionBody")}</p>
        </section>
      </div>
      <p className="yk-shop-release-pro">{t("proDiscount")}</p>
      <footer className="yk-packs-market-actions">
        <Button variant="secondary" onClick={onClose}>
          {t("dismiss")}
        </Button>
        <Link
          href="/shop"
          onClick={onClose}
          className="yk-button yk-button-primary"
        >
          {t("openShop")}
        </Link>
      </footer>
    </Modal>
  );
}

export function ShopReleaseAnnouncementPreview() {
  const t = useTranslations("shopReleaseAnnouncement");
  const [open, setOpen] = useState(true);
  return (
    <>
      <Button onClick={() => setOpen(true)}>{t("title")}</Button>
      <ShopReleaseAnnouncement open={open} onClose={() => setOpen(false)} />
    </>
  );
}
