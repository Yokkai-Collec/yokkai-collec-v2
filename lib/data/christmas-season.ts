export const christmasSchedule = {
  startsAt: "2026-12-10T20:00:00+01:00",
  endsAt: "2026-12-25T20:00:00+01:00"
};

export const christmasEnabled =
  process.env.NEXT_PUBLIC_CHRISTMAS_PREVIEW !== "false";
export const christmasPreview =
  process.env.NODE_ENV === "development" &&
  process.env.NEXT_PUBLIC_CHRISTMAS_PREVIEW === "true";

export function getChristmasPhase(
  now = Date.now(),
  schedule = christmasSchedule
) {
  if (now < Date.parse(schedule.startsAt)) return "upcoming";
  return now < Date.parse(schedule.endsAt) ? "live" : "ended";
}

export function christmasContentAvailable(now = Date.now()) {
  return (
    christmasEnabled && (christmasPreview || getChristmasPhase(now) !== "upcoming")
  );
}
