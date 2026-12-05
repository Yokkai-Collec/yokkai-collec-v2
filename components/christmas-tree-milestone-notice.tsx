"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, Modal } from "@/components/ui";
import {
  christmasTreeUrl,
  useChristmasContentAvailable
} from "@/lib/data/christmas-event";
import { startVisiblePolling } from "@/lib/ui/visible-polling";
import { createClient } from "@/utils/supabase/client";
import "@/styles/christmas-tree-notice.css";

function observeDialogs(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributeFilter: ["open"]
  });
  return () => observer.disconnect();
}

function hasOtherOpenDialog() {
  return !!document.querySelector(
    "dialog[open]:not(.yk-tree-milestone-notice)"
  );
}

export function ChristmasTreeMilestoneNotice() {
  const available = useChristmasContentAvailable();
  const [userId, setUserId] = useState<string>();

  useEffect(() => {
    if (!available) return;
    const {
      data: { subscription }
    } = createClient().auth.onAuthStateChange((_event, session) =>
      setUserId(session?.user.id)
    );
    return () => subscription.unsubscribe();
  }, [available]);

  return available && userId ? <PendingTreeMilestones key={userId} /> : null;
}

function PendingTreeMilestones() {
  const t = useTranslations("christmas.tree");
  const format = useFormatter();
  const router = useRouter();
  const otherDialog = useSyncExternalStore(
    observeDialogs,
    hasOtherOpenDialog,
    () => false
  );
  const [milestones, setMilestones] = useState<number[]>([]);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const saving = useRef(false);
  const request = useRef<AbortController>(null);

  useEffect(() => {
    async function refresh() {
      if (saving.current) return;
      request.current?.abort();
      const controller = new AbortController();
      request.current = controller;
      try {
        const { data, error } = await createClient()
          .rpc("christmas_tree_milestone_notices", {})
          .abortSignal(controller.signal);
        if (!error && !controller.signal.aborted)
          setMilestones(data as number[]);
      } catch {
        // Keep the current notice and retry the next time the client refreshes.
      }
    }
    const stop = startVisiblePolling(() => void refresh(), 60_000);
    return () => {
      stop();
      request.current?.abort();
    };
  }, []);

  async function acknowledge(openTree: boolean) {
    if (saving.current || !milestones.length) return;
    saving.current = true;
    request.current?.abort();
    setPending(true);
    setFailed(false);
    try {
      const { data, error } = await createClient().rpc(
        "christmas_tree_milestone_notices",
        { p_seen: milestones }
      );
      if (error) throw error;
      setMilestones(data as number[]);
      if (openTree) router.push(christmasTreeUrl);
    } catch {
      setFailed(true);
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  const progress = (value: number) =>
    format.number(value / 100, { style: "percent" });
  const latest = milestones.at(-1);
  if (latest === undefined || otherDialog) return null;

  return (
    <Modal
      open
      title={t("milestoneReached", { progress: progress(latest) })}
      onClose={() => void acknowledge(false)}
      className="yk-tree-milestone-notice"
    >
      <div className="yk-tree-milestone-notice-body">
        <Image
          src="/assets/events/christmas/community-tree.webp"
          alt=""
          width={700}
          height={850}
          loading="eager"
          unoptimized
        />
        {milestones.length > 1 && (
          <ul aria-label={t("noticeMilestones")}>
            {milestones.map(milestone => (
              <li key={milestone}>{progress(milestone)}</li>
            ))}
          </ul>
        )}
        <p>{t("noticeDescription")}</p>
        {failed && <p role="alert">{t("rewardConfirmFailed")}</p>}
        <Button disabled={pending} onClick={() => void acknowledge(true)}>
          {t("noticeOpenTree")}
        </Button>
      </div>
    </Modal>
  );
}
