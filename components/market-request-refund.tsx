"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@/components/ui";
import { markNotificationRead } from "@/lib/data/notifications";
import type { NotificationItem } from "@/lib/notification-item";

export default function MarketRequestRefund({
  items,
  selected,
  onClose,
  refresh
}: {
  items: NotificationItem[];
  selected?: string;
  onClose: () => void;
  refresh: () => void;
}) {
  const t = useTranslations("topbar");
  const [dismissedRefunds, setDismissedRefunds] = useState<string[]>([]);
  const refunds = items.filter(
    n =>
      n.kind === "request-refund" &&
      (selected
        ? n.id === selected
        : !n.read && !dismissedRefunds.includes(n.id))
  );
  function dismissRefunds() {
    onClose();
    if (refunds.every(n => n.read)) return;
    setDismissedRefunds(ids => [...ids, ...refunds.map(n => n.id)]);
    void Promise.allSettled(refunds.map(n => markNotificationRead(n.id))).then(
      refresh
    );
  }
  if (!refunds.length) return null;
  return (
    <Modal
      open
      onClose={dismissRefunds}
      title={
        refunds.length === 1 ? refunds[0].title : t("notificationRefundsTitle")
      }
      className="yk-request-refund"
    >
      <ul className="space-y-3 text-sm leading-relaxed">
        {refunds.map(item => (
          <li key={item.id}>
            {item.text}
            {item.refundCards && item.refundCards.length > 1 && (
              <details className="mt-2" open={!!selected}>
                <summary className="cursor-pointer font-semibold text-accent-gold">
                  {t("notificationRefundDetails")}
                </summary>
                <ul className="mt-2 divide-y divide-veil">
                  {item.refundCards.map((card, index) => (
                    <li
                      className="flex items-center justify-between gap-3 py-2 text-xs"
                      key={index}
                    >
                      <span>{card.name}</span>
                      <strong className="shrink-0">
                        {t("notificationRefundAmount", { amount: card.amount })}
                      </strong>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        ))}
      </ul>
      <div className="mt-5 flex justify-end">
        <Button onClick={dismissRefunds}>
          {t("notificationRefundDismiss")}
        </Button>
      </div>
    </Modal>
  );
}
