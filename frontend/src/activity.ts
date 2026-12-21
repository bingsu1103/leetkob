import type { MySubmissionSummary } from "./api.js";

const calendar = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Ho_Chi_Minh",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const dayMs = 86400000;

// Use UTC for arithmetic on calendar dates already converted to Vietnamese time.
export function activity(
  items: MySubmissionSummary[],
  months: number,
  now: Date,
) {
  const end = Date.parse(calendar.format(now));
  const start = new Date(end);
  const date = start.getUTCDate();
  start.setUTCDate(1);
  start.setUTCMonth(start.getUTCMonth() - months);
  const last = new Date(
    Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0),
  ).getUTCDate();
  start.setUTCDate(Math.min(last, date));
  const counts = new Map<string, number>();
  let missing = 0;
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const time = item.submittedAt ? Date.parse(item.submittedAt) : NaN;
    if (!Number.isFinite(time)) {
      missing++;
      continue;
    }
    const key = calendar.format(time);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const days = [];
  let total = 0,
    active = 0,
    streak = 0,
    longest = 0;
  for (let time = start.getTime(); time <= end; time += dayMs) {
    const key = new Date(time).toISOString().slice(0, 10);
    const count = counts.get(key) ?? 0;
    days.push({ key, count });
    total += count;
    if (count) {
      active++;
      streak++;
      longest = Math.max(longest, streak);
    } else if (time !== end) streak = 0;
  }
  return {
    days,
    total,
    active,
    streak,
    longest,
    missing,
    offset: (start.getUTCDay() + 6) % 7,
  };
}
