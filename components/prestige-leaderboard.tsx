"use client";

import { useEffect, useRef, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { StyledPlayerAvatar } from "@/components/styled-player-avatar";
import { PlayerProBadge } from "@/components/styled-player-name";
import { Button, Modal, Pagination } from "@/components/ui";
import { PrestigePlayerBinder } from "@/components/prestige-player-binder";
import { PrestigeEmblem } from "@/components/prestige-emblem";
import { createClient } from "@/utils/supabase/client";
import type {
  BoardPreview,
  PrestigePlayer,
  LoadPrestigeBoard,
  PrestigeBoardPage,
  PrestigeStage
} from "@/lib/ui/binder-prestige";

const fetchBoard: LoadPrestigeBoard = async (key, stage, offset, limit) => {
  const { data, error } = await createClient().rpc(
    "get_binder_stage_leaderboard",
    {
      p_binder_key: key,
      p_stage: stage,
      p_offset: offset,
      p_limit: limit
    }
  );
  if (error || !data) throw new Error("PRESTIGE_BOARD_UNAVAILABLE");
  return data;
};

const pageSize = 10;
const rankNumber = (rank: number) => "#" + String(rank).padStart(3, "0");

export function PrestigeLeaderboard({
  binderKey,
  binderName,
  initialStage,
  maxStage,
  previewBoard,
  onClose
}: {
  binderKey: string;
  binderName: string;
  initialStage: PrestigeStage;
  maxStage: PrestigeStage;
  previewBoard?: BoardPreview;
  onClose: () => void;
}) {
  const loadBoard = previewBoard?.load ?? fetchBoard;
  const [player, setPlayer] = useState<PrestigePlayer>();
  const t = useTranslations("collectionUi.prestige");
  const format = useFormatter();
  const [stage, setStage] = useState(initialStage);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<PrestigeBoardPage | null>();
  const [retry, setRetry] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const showMine = useRef(false);
  useEffect(() => {
    let active = true;
    void loadBoard(binderKey, stage, (page - 1) * pageSize, pageSize).then(
      data => {
        if (active) setResult(data);
      },
      () => {
        if (active) setResult(null);
      }
    );
    return () => {
      active = false;
    };
  }, [binderKey, stage, page, loadBoard, retry]);
  useEffect(() => {
    if (!result || !list.current) return;
    if (showMine.current) {
      list.current
        .querySelector("[data-me]")
        ?.scrollIntoView({ block: "center" });
      showMine.current = false;
    } else list.current.scrollTop = 0;
  }, [result]);
  function changePage(next: number) {
    if (next === page) return;
    setResult(undefined);
    setPage(next);
  }
  function findMe() {
    if (result?.myIndex == null) return;
    const target = Math.floor(result.myIndex / pageSize) + 1;
    if (target === page) {
      list.current
        ?.querySelector("[data-me]")
        ?.scrollIntoView({ block: "center" });
    } else {
      showMine.current = true;
      changePage(target);
    }
  }
  return (
    <Modal
      open
      onClose={player ? () => setPlayer(undefined) : onClose}
      title={
        player
          ? t("visit", { name: player.name, binder: binderName })
          : t("board")
      }
      hideTitle
      className={
        player
          ? "yk-stage-board yk-player-preview yk-player-binder"
          : "yk-stage-board"
      }
    >
      <div className="yk-board-content" data-stage={stage} hidden={!!player}>
        <header>
          <span>{binderName}</span>
          <h3>{t("board")}</h3>
        </header>
        <div className="yk-board-tabs" role="group" aria-label={t("board")}>
          {([1, 2, 3] as const).map(s =>
            s > maxStage ? null : (
              <button
                key={s}
                type="button"
                aria-pressed={stage === s}
                onClick={() => {
                  if (s === stage) return;
                  showMine.current = false;
                  setResult(undefined);
                  setStage(s);
                  setPage(1);
                }}
              >
                <PrestigeEmblem stage={s} />
                {t("rank" + s)}
              </button>
            )
          )}
        </div>
        {result === null ? (
          <div role="alert">
            {t("boardError")}{" "}
            <Button
              variant="secondary"
              onClick={() => {
                setResult(undefined);
                setRetry(n => n + 1);
              }}
            >
              {t("retry")}
            </Button>
          </div>
        ) : !result ? (
          <p role="status">{t("loading")}</p>
        ) : !result.total ? (
          <p role="status">{t("boardEmpty")}</p>
        ) : (
          <>
            <div className="yk-board-meta">
              <span>{t("boardPlayers", { count: result.total })}</span>
              {result.myRank ? (
                <button type="button" onClick={findMe}>
                  {t("myRank")} <strong>{rankNumber(result.myRank)}</strong>{" "}
                  <span aria-hidden="true">⌖</span>
                </button>
              ) : (
                <span>{t("noRank")}</span>
              )}
            </div>
            <div className="yk-board-list" ref={list} tabIndex={0}>
              <table aria-label={binderName + " · " + t("rank" + stage)}>
                <thead>
                  <tr>
                    <th>{t("boardRank")}</th>
                    <th>{t("boardPlayer")}</th>
                    <th>{t("obtainedOn")}</th>
                  </tr>
                </thead>
                <tbody>
                  {result.items.map(entry => (
                    <tr
                      key={entry.rank}
                      data-me={entry.mine || undefined}
                      data-place={entry.rank}
                    >
                      <td>
                        <strong>{rankNumber(entry.rank)}</strong>
                      </td>
                      <td>
                        <div>
                          <span className="yk-board-avatar" aria-hidden="true">
                            <StyledPlayerAvatar
                              cosmetics={entry.profileStyle}
                              name={entry.name}
                              image={entry.avatar ?? undefined}
                              size={34}
                            />
                          </span>
                          <button
                            type="button"
                            className="yk-board-player"
                            aria-haspopup="dialog"
                            aria-label={t("visit", {
                              name: entry.name,
                              binder: binderName
                            })}
                            onClick={() => setPlayer(entry)}
                          >
                            {entry.name}
                          </button>
                          {!player && (
                            <PlayerProBadge
                              name={entry.name}
                              cosmetics={entry.profileStyle}
                            />
                          )}
                          {entry.mine && <em>{t("me")}</em>}
                        </div>
                      </td>
                      <td>
                        <time dateTime={entry.at}>
                          {format.dateTime(new Date(entry.at), {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                            timeZone: "UTC"
                          })}
                        </time>
                        <span className="yk-board-arrow" aria-hidden="true">
                          ›
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {result.total > pageSize && (
              <Pagination
                page={page}
                pageCount={Math.ceil(result.total / pageSize)}
                onPageChange={changePage}
              />
            )}
            <small>{t("boardNote")}</small>
          </>
        )}
      </div>
      {player && (
        <PrestigePlayerBinder
          player={player}
          binderKey={binderKey}
          binderName={binderName}
          stage={stage}
          preview={previewBoard}
          onClose={() => setPlayer(undefined)}
        />
      )}
    </Modal>
  );
}
