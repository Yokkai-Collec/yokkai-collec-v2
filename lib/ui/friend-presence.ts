import type { useFormatter, useTranslations } from "next-intl";
import type { FriendUser } from "@/lib/data/friends";

export function localizedPresence(
  person: Pick<FriendUser, "isOnline" | "lastSeenAt">,
  t: ReturnType<typeof useTranslations<"socialFriends">>,
  format: ReturnType<typeof useFormatter>
) {
  if (person.isOnline) return t("online");
  if (!person.lastSeenAt) return t("neverSeen");
  const date = new Date(person.lastSeenAt);
  const minutes = Math.floor(Math.max(0, Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return t("justSeen");
  if (minutes < 60) return t("seenMinutes", { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("seenHours", { count: hours });
  const days = Math.floor(hours / 24);
  if (days < 7) return t("seenDays", { count: days });
  return t("seenDate", {
    date: format.dateTime(date, {
      dateStyle: "short",
      timeStyle: "short",
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone
    })
  });
}
