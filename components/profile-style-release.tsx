"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { StyledPlayerAvatar } from "@/components/styled-player-avatar";
import { StyledPlayerName } from "@/components/styled-player-name";
import { Modal } from "@/components/ui";
import "@/styles/profile-style-release.css";

const seen = new Set<string>();

export default function ProfileStyleRelease({
  playerId
}: {
  playerId: string;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const key = "yokkai:announcement:profile-style-v1:" + playerId;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    function ready() {
      if (controller.signal.aborted || seen.has(key)) return false;
      try {
        if (window.localStorage.getItem(key)) return false;
      } catch {}
      if (document.hidden || document.querySelector("dialog[open]")) {
        timer = setTimeout(show, 500);
        return false;
      }
      return true;
    }
    async function show() {
      if (!ready()) return;
      // Recheck only unseen announcements. The tab may have slept since login.
      try {
        const response = await fetch("/api/pro/benefits", {
          cache: "no-store",
          signal: controller.signal
        });
        if (!response.ok) return;
        const status = await response.json();
        if (status?.active !== true || status.userId !== playerId) return;
      } catch {
        return;
      }
      if (!ready()) return;
      seen.add(key);
      try {
        window.localStorage.setItem(key, "1");
      } catch {}
      setOpen(true);
    }
    timer = setTimeout(show, 1600);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [playerId]);
  return open ? (
    <ProfileStyleAnnouncement onClose={() => setOpen(false)} />
  ) : null;
}

const samples = [
  {
    name: "Akira",
    image: "levi",
    avatarFrame: "koi",
    font: "script",
    color: "#ffd393"
  },
  {
    name: "Sora",
    image: "gojou",
    avatarFrame: "tempest",
    font: "comic",
    color: "#b5e3ff"
  },
  {
    name: "Luna",
    image: "luffy",
    avatarFrame: "inferno",
    font: "retro",
    color: "#ffb2dd"
  }
] as const;

export function ProfileStyleAnnouncement({ onClose }: { onClose: () => void }) {
  const t = useTranslations("profileUi.styleRelease");
  return (
    <Modal
      open
      onClose={onClose}
      title={t("title")}
      hideTitle
      className="yk-style-release"
    >
      <div className="yk-style-release-art" aria-hidden="true">
        {samples.map(({ name, image, avatarFrame, font, color }) => {
          const cosmetics = {
            active: true,
            style: { avatarFrame, font, color, effect: "solid" as const }
          };
          return (
            <div key={name}>
              <StyledPlayerAvatar
                name={name}
                image={`/assets/landing/${image}.webp`}
                size={76}
                cosmetics={cosmetics}
              />
              <StyledPlayerName name={name} cosmetics={cosmetics} />
            </div>
          );
        })}
      </div>
      <div className="yk-style-release-copy">
        <p className="yk-style-release-tag">
          <span aria-hidden="true">✦</span>
          {t("label")}
        </p>
        <h2 aria-hidden="true">{t("title")}</h2>
        <p>{t("intro")}</p>
        <Link
          href="/profile?edition=style"
          className="yk-button yk-button-primary"
          onClick={onClose}
        >
          {t("action")} <span aria-hidden="true">→</span>
        </Link>
      </div>
    </Modal>
  );
}
