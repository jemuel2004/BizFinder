/**
 * A small parser for the common subset of the OpenStreetMap opening_hours
 * syntax: "24/7", "Mo-Fr 08:00-17:00; Sa 08:00-12:00", "Mo,We 09:00-12:00,13:00-18:00",
 * "Su off", "PH off" (ignored) and bare times ("08:00-20:00", every day).
 * Anything else returns null so the raw text is shown instead of a wrong guess.
 */
export type Week = [number, number][][]; // index 0 = Monday, minutes since midnight

const DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];
export const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function parseDays(sel: string): number[] | null {
  const out = new Set<number>();
  for (const part of sel.split(",")) {
    const p = part.trim();
    if (!p) continue;
    if (p === "PH" || p === "SH") continue;
    const range = p.match(/^([A-Z][a-z])\s*-\s*([A-Z][a-z])$/);
    if (range) {
      const a = DAYS.indexOf(range[1]);
      const b = DAYS.indexOf(range[2]);
      if (a < 0 || b < 0) return null;
      for (let i = a; ; i = (i + 1) % 7) {
        out.add(i);
        if (i === b) break;
      }
      continue;
    }
    const d = DAYS.indexOf(p);
    if (d < 0) return null;
    out.add(d);
  }
  return [...out];
}

function parseTimes(spec: string): [number, number][] | null {
  const out: [number, number][] = [];
  for (const part of spec.split(",")) {
    const m = part.trim().match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\+?$/);
    if (!m) return null;
    const start = Number(m[1]) * 60 + Number(m[2]);
    let end = Number(m[3]) * 60 + Number(m[4]);
    if (start > 24 * 60 || end > 48 * 60) return null;
    if (end <= start) end += 24 * 60; // past midnight
    out.push([start, end]);
  }
  return out;
}

export function parseOpeningHours(raw: string | null | undefined): Week | null {
  if (!raw) return null;
  const text = raw.trim();
  if (!text) return null;
  const week: Week = Array.from({ length: 7 }, () => []);
  if (/^24\/7$/.test(text) || /^Mo-Su 00:00-24:00$/.test(text)) {
    for (const d of week) d.push([0, 24 * 60]);
    return week;
  }
  let parsedAny = false;
  for (const ruleRaw of text.split(";")) {
    const rule = ruleRaw.trim();
    if (!rule) continue;
    const m = rule.match(/^((?:(?:[A-Z][a-z]|PH|SH)(?:\s*-\s*[A-Z][a-z])?\s*,?\s*)+)\s+(.+)$/);
    let days: number[] | null;
    let spec: string;
    if (m && /^[A-Z]/.test(rule)) {
      days = parseDays(m[1].replace(/\s+/g, ""));
      spec = m[2].trim();
    } else {
      days = [0, 1, 2, 3, 4, 5, 6];
      spec = rule;
    }
    if (!days) return null;
    if (days.length === 0) continue; // holiday-only rule
    if (/^(off|closed)$/i.test(spec)) {
      for (const d of days) week[d] = [];
      parsedAny = true;
      continue;
    }
    if (spec === "24/7" || spec === "00:00-24:00") {
      for (const d of days) week[d] = [[0, 24 * 60]];
      parsedAny = true;
      continue;
    }
    const times = parseTimes(spec);
    if (!times) return null;
    for (const d of days) week[d] = times.map((t) => [...t] as [number, number]);
    parsedAny = true;
  }
  return parsedAny ? week : null;
}

/** Manila local time (UTC+8, no daylight saving). */
function manilaNow(at = new Date()) {
  const t = new Date(at.getTime() + 8 * 3_600_000);
  return { day: (t.getUTCDay() + 6) % 7, minute: t.getUTCHours() * 60 + t.getUTCMinutes() };
}

/** Today's weekday in Manila (0 = Monday), matching the Week index. */
export const manilaWeekday = (at = new Date()) => manilaNow(at).day;

export function openState(week: Week, at = new Date()): { open: boolean; label: string } {
  const { day, minute } = manilaNow(at);
  const prev = (day + 6) % 7;
  // Spans from yesterday that run past midnight.
  for (const [s, e] of week[prev]) if (e > 24 * 60 && minute < e - 24 * 60) return { open: true, label: `Open until ${formatMinute(e - 24 * 60)}` };
  for (const [s, e] of week[day]) {
    if (minute >= s && minute < e) return { open: true, label: e >= 24 * 60 && s === 0 ? "Open 24 hours" : `Open until ${formatMinute(e % (24 * 60))}` };
  }
  const later = week[day].find(([s]) => s > minute);
  if (later) return { open: false, label: `Opens at ${formatMinute(later[0])}` };
  for (let i = 1; i <= 7; i++) {
    const d = (day + i) % 7;
    if (week[d].length) return { open: false, label: `Opens ${i === 1 ? "tomorrow" : SHORT[d]} at ${formatMinute(week[d][0][0])}` };
  }
  return { open: false, label: "Closed" };
}

export function formatMinute(min: number) {
  const m = ((min % (24 * 60)) + 24 * 60) % (24 * 60);
  const h = Math.floor(m / 60);
  const mm = m % 60;
  const suffix = h < 12 ? "AM" : "PM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(mm).padStart(2, "0")} ${suffix}`;
}

/** Rows for display, grouping consecutive days with the same hours ("Mon–Fri", "8:00 AM – 5:00 PM"). */
export function describeWeek(week: Week): { days: string; hours: string }[] {
  const label = (spans: [number, number][]) =>
    spans.length === 0
      ? "Closed"
      : spans.map(([s, e]) => (s === 0 && e >= 24 * 60 ? "Open 24 hours" : `${formatMinute(s)} – ${formatMinute(e)}`)).join(", ");
  const rows: { days: string; hours: string }[] = [];
  let start = 0;
  for (let i = 1; i <= 7; i++) {
    if (i === 7 || label(week[i]) !== label(week[start])) {
      rows.push({ days: i - 1 === start ? DAY_NAMES[start] : `${SHORT[start]}–${SHORT[i - 1]}`, hours: label(week[start]) });
      start = i;
    }
  }
  return rows;
}
