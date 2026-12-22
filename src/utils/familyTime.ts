/**
 * familyTime.ts
 *
 * The family's calendar. Daily/weekly quest resets and streak days roll over
 * at midnight in this time zone (US Eastern, DST-aware), not UTC.
 */

export const FAMILY_TIME_ZONE = "America/New_York";

const dayParts = new Intl.DateTimeFormat("en-US", {
  timeZone: FAMILY_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The family-local calendar day of `date`, as "YYYY-MM-DD". */
export function familyDay(date: Date): string {
  const parts = dayParts.formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** The family-local Sunday that starts `date`'s week, as "YYYY-MM-DD". */
export function familyWeekStart(date: Date): string {
  // Calendar arithmetic on the local day string — no time-zone offsets involved.
  const d = new Date(`${familyDay(date)}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

const shortDate = new Intl.DateTimeFormat("en-US", {
  timeZone: FAMILY_TIME_ZONE,
  weekday: "short",
  month: "short",
  day: "numeric",
});

/**
 * A friendly family-local day label for `date` as seen at `now`:
 * "Today", "Yesterday", or e.g. "Mon, Dec 21".
 */
export function familyDayLabel(date: Date, now: Date): string {
  const day = familyDay(date);
  const today = familyDay(now);
  if (day === today) return "Today";
  const yesterday = new Date(`${today}T00:00:00Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  if (day === yesterday.toISOString().slice(0, 10)) return "Yesterday";
  return shortDate.format(date);
}
