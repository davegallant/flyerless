// Ontario grocery flyers switch on Thursdays. Data fetched before the latest switch is stale.

export const FLYER_DAY = 4; // Thursday
export const FLYER_HOUR = 6; // refresh at 6 a.m., local time

/** The most recent Thursday 6 a.m. at or before `now`. */
export function lastFlyerStart(now = new Date()) {
  const d = new Date(now);
  d.setHours(FLYER_HOUR, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() - FLYER_DAY + 7) % 7));
  if (d > now) d.setDate(d.getDate() - 7);
  return d;
}

/** The next Thursday 6 a.m. after `now`. */
export function nextFlyerStart(now = new Date()) {
  const d = lastFlyerStart(now);
  d.setDate(d.getDate() + 7);
  return d;
}

/** Whether data fetched at `ingestedAt` (ISO string, or nothing) predates the current flyers. */
export const isStale = (ingestedAt, now = new Date()) => !ingestedAt || new Date(ingestedAt) < lastFlyerStart(now);

// --- sale end dates ------------------------------------------------------------------
// Items carry `endsAt`, the last day of their price as a local date ("2026-12-09").

/** A date as a local "YYYY-MM-DD". */
export const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

/** The last day of the current flyer week (the Wednesday), for flyers that don't say. */
export function flyerWeekEnd(now = new Date()) {
  const d = lastFlyerStart(now);
  d.setDate(d.getDate() + 6);
  return localDay(d);
}

/** Whether a price that ends on `endsAt` is over by `today` (both "YYYY-MM-DD"). */
export const hasEnded = (endsAt, today = localDay()) => !!endsAt && endsAt < today;

/** Whether a price starts after `today` ("weekend only" deals in a flyer fetched earlier).
 *  @param {string | null | undefined} startsAt @param {string} [today] */
export const notStarted = (startsAt, today = localDay()) => !!startsAt && startsAt > today;

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** @param {string} s "YYYY-MM-DD" */
const parseDay = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };

/** "ended", "ends today", "ends tomorrow", "ends Sun" (within a week), "until Dec 31", or null. */
export function endLabel(endsAt, today = localDay()) {
  if (!endsAt) return null;
  const days = Math.round((parseDay(endsAt).getTime() - parseDay(today).getTime()) / 864e5);
  if (days < 0) return "ended";
  if (days === 0) return "ends today";
  if (days === 1) return "ends tomorrow";
  const d = parseDay(endsAt);
  return days < 7 ? `ends ${WEEKDAYS[d.getDay()]}` : `until ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}
