"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@/components/ui";
import { PrestigeEmblem } from "@/components/prestige-emblem";
import { YokaiCard } from "@/components/yokai-card";
import { getFriendPaniniAlbumCardsPage } from "@/lib/data/profile";
import {
  masterCardFor,
  prestigeActive,
  type BoardPreview,
  type BinderPrestige,
  type PrestigePlayer,
  type PrestigeStage
} from "@/lib/ui/binder-prestige";
import "@/styles/player-profile-preview.css";

const CompactProfile = dynamic(() =>
  import("@/components/profile").then(mod => mod.ProfileExperience)
);

type Props = {
  player: PrestigePlayer;
  binderName: string;
  binderKey: string;
  stage: PrestigeStage;
  preview?: BoardPreview;
  onClose: () => void;
};

export function PrestigePlayerBinder(props: Props) {
  const { player, preview, onClose } = props;
  const t = useTranslations();
  const adapter = useMemo(() => preview?.profile(player), [preview, player]);
  return (
    <>
      <button type="button" className="yk-player-back" onClick={onClose}>
        ← {t("collectionUi.prestige.backBoard")}
      </button>
      {/* Keep lazy profile actions from reopening the parent dialog above their own modal. */}
      <Suspense
        fallback={<p role="status">{t("collectionUi.prestige.loading")}</p>}
      >
        <CompactProfile
          compact
          identifier={player.playerId}
          adapter={adapter}
          compactBoardHeader={<PrestigeShowcase {...props} />}
        />
      </Suspense>
      {!preview && (
        <Link
          className="yk-button yk-button-secondary yk-player-preview-link"
          href={"/profile/" + encodeURIComponent(player.name)}
        >
          {t("playerPreview.fullProfile")}
        </Link>
      )}
    </>
  );
}

function PrestigeShowcase({
  player,
  binderName,
  binderKey,
  stage,
  preview
}: Props) {
  const t = useTranslations("collectionUi.prestige");
  const [retry, setRetry] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [state, setState] = useState<BinderPrestige | null>();
  const loadCards = preview?.cards ?? getFriendPaniniAlbumCardsPage;
  useEffect(() => {
    let active = true;
    void loadCards(player.playerId, { license: binderKey, pageSize: 1 }).then(
      data => {
        if (active) setState(data.prestige ?? null);
      },
      () => {
        if (active) setState(null);
      }
    );
    return () => {
      active = false;
    };
  }, [player.playerId, binderKey, loadCards, retry]);
  if (state === undefined) return <p role="status">{t("loading")}</p>;
  if (state && !prestigeActive(state))
    return <p role="status">{t("prestigePaused")}</p>;
  // A Master can also appear on the two earlier leaderboards.
  const master = stage === 3 && state?.stage === 3 ? state.masterCard : null;
  const card = master
    ? {
        ...master,
        id: master.cardId,
        category: master.category ?? ""
      }
    : state?.firstCard;
  if (!card)
    return (
      <div role="alert">
        {t("visitError")}{" "}
        <Button
          variant="secondary"
          onClick={() => {
            setState(undefined);
            setRetry(n => n + 1);
          }}
        >
          {t("retry")}
        </Button>
      </div>
    );
  const framed = card.owned && prestigeActive(state);
  const renderCard = (animated: boolean) => (
    <YokaiCard
      {...card}
      anime={binderName}
      prestige={framed}
      masterCard={master ? masterCardFor(state, master.cardId) : undefined}
      masterBadgeLabel={
        framed && stage === 3 && state?.stage === 3 ? t("rank3") : undefined
      }
      animated={animated}
    />
  );
  return (
    <div className="yk-player-showcase" data-stage={stage}>
      <button
        type="button"
        className="yk-player-feature"
        onClick={() => setZoom(true)}
        aria-haspopup="dialog"
      >
        <span className="yk-player-details">
          <span className="yk-player-rank">
            <PrestigeEmblem stage={stage} />
            {t("rank" + stage)} · #{String(player.rank).padStart(3, "0")}
          </span>
          <strong>{binderName}</strong>
          <span className="yk-player-pick">
            {t(master ? "masterCard" : "firstCard")}
          </span>
          <span>{card.name}</span>
          {!card.owned && <small>{t("unowned")}</small>}
        </span>
        {renderCard(false)}
      </button>
      {zoom && (
        <Modal
          open
          title={card.name}
          onClose={() => setZoom(false)}
          className="yk-player-zoom"
        >
          {renderCard(true)}
        </Modal>
      )}
    </div>
  );
}
