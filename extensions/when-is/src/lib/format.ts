import type { Moment, ParseResult } from "./parser";

/* ------------------------------------------------------------------ */
/* Helpers                                                              */
/* ------------------------------------------------------------------ */

const MS_MINUTE = 60_000;
const MS_HOUR = 60 * MS_MINUTE;
const MS_DAY = 24 * MS_HOUR;

const pad = (n: number, width = 2): string => String(Math.abs(n)).padStart(width, "0");

/** Number of calendar days from `a` to `b` (local dates, DST-safe). */
export function calendarDayDiff(a: Date, b: Date): number {
  const ua = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const ub = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((ub - ua) / MS_DAY);
}

function plural(n: number, unit: string): string {
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

/** Local UTC offset of `d` formatted as "+HH:MM" / "-HH:MM". */
function offsetString(d: Date, separator = ":"): string {
  const off = -d.getTimezoneOffset(); // minutes east of UTC
  const sign = off >= 0 ? "+" : "-";
  return `${sign}${pad(Math.floor(Math.abs(off) / 60))}${separator}${pad(Math.abs(off) % 60)}`;
}

function dateFormatter(opts: { withWeekday: boolean; withYear: boolean; withTime: boolean }): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(undefined, {
    weekday: opts.withWeekday ? "short" : undefined,
    month: "short",
    day: "numeric",
    year: opts.withYear ? "numeric" : undefined,
    hour: opts.withTime ? "numeric" : undefined,
    minute: opts.withTime ? "2-digit" : undefined,
  });
}

function timeFormatter(): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" });
}

/* ------------------------------------------------------------------ */
/* Public API                                                           */
/* ------------------------------------------------------------------ */

/** "Fri, Dec 18, 2026" or "Fri, Dec 18, 2026, 3:00 PM" (system locale). */
export function formatMoment(m: Moment, opts?: { withWeekday?: boolean; withYear?: boolean }): string {
  return dateFormatter({
    withWeekday: opts?.withWeekday ?? true,
    withYear: opts?.withYear ?? true,
    withTime: m.hasTime,
  }).format(m.date);
}

/**
 * Single date: formatMoment(start).
 * Range: "Wed, Dec 9 → Tue, Dec 29, 2026" (start year omitted when both sides share it);
 * a timed range on a single day collapses to "Wed, Dec 9, 2026, 2:00 PM → 4:00 PM".
 */
export function formatResultTitle(r: ParseResult): string {
  if (r.kind !== "range" || !r.end) return formatMoment(r.start);
  const { start, end } = r;
  if (start.hasTime && end.hasTime && calendarDayDiff(start.date, end.date) === 0) {
    return `${formatMoment(start)} → ${timeFormatter().format(end.date)}`;
  }
  const sameYear = start.date.getFullYear() === end.date.getFullYear();
  return `${formatMoment(start, { withYear: !sameYear })} → ${formatMoment(end)}`;
}

/** Relative phrase for a single point in time ("tomorrow", "in 3 weeks", "in 2 hours", "5 days ago"). */
export function formatRelativeMoment(m: Moment, now: Date): string {
  const days = calendarDayDiff(now, m.date);

  // Timed moments on the same calendar day (or within 24h) get an hour/minute phrase.
  if (m.hasTime) {
    const deltaMs = m.date.getTime() - now.getTime();
    const abs = Math.abs(deltaMs);
    if (days === 0 || abs < 12 * MS_HOUR) {
      if (abs < MS_MINUTE) return "now";
      let phrase: string;
      // Round to whole minutes first so 59m30s becomes "1 hour", never "60 minutes".
      const totalMinutes = Math.round(abs / MS_MINUTE);
      if (totalMinutes < 60) {
        phrase = plural(totalMinutes, "minute");
      } else {
        const hours = Math.floor(totalMinutes / 60);
        const minutes = totalMinutes % 60;
        // Show minutes only for short spans ("in 1 hour 30 minutes"), otherwise round to hours.
        phrase =
          hours < 3 && minutes > 0
            ? `${plural(hours, "hour")} ${plural(minutes, "minute")}`
            : plural(Math.round(totalMinutes / 60), "hour");
      }
      return deltaMs >= 0 ? `in ${phrase}` : `${phrase} ago`;
    }
  }

  return relativeDays(days);
}

/**
 * Day-based rounding:
 * - 0 / ±1 → today / tomorrow / yesterday
 * - < 14 days → exact days
 * - < 60 days → weeks when an exact multiple of 7, otherwise exact days
 * - < 548 days (~18 months) → "about N months" (30.44-day months)
 * - beyond → "about N years"
 */
function relativeDays(days: number): string {
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  if (days === -1) return "yesterday";
  const abs = Math.abs(days);
  let phrase: string;
  if (abs < 14) phrase = plural(abs, "day");
  else if (abs < 60) phrase = abs % 7 === 0 ? plural(abs / 7, "week") : plural(abs, "day");
  else if (abs < 548) phrase = `about ${plural(Math.round(abs / 30.44), "month")}`;
  else phrase = `about ${plural(Math.round(abs / 365.25), "year")}`;
  return days > 0 ? `in ${phrase}` : `${phrase} ago`;
}

/**
 * Single date → formatRelativeMoment.
 * Range → "starts tomorrow · ends in 3 weeks" (future), "started 2 days ago · ends in 5 days"
 * (ongoing), "started 2 weeks ago · ended yesterday" (past).
 */
export function formatRelative(r: ParseResult, now: Date): string {
  if (r.kind !== "range" || !r.end) return formatRelativeMoment(r.start, now);
  const startRel = formatRelativeMoment(r.start, now);
  const endRel = formatRelativeMoment(r.end, now);
  const startFuture = isFuture(r.start, now);
  const endFuture = isFuture(r.end, now);
  const startVerb = startFuture ? "starts" : "started";
  const endVerb = endFuture ? "ends" : "ended";
  return `${startVerb} ${startRel} · ${endVerb} ${endRel}`;
}

/** Whether a moment is still upcoming. A date-only moment counts as "upcoming" through the end of its day. */
function isFuture(m: Moment, now: Date): boolean {
  if (m.hasTime) return m.date.getTime() > now.getTime();
  return calendarDayDiff(now, m.date) >= 0;
}

/**
 * Ranges only (undefined for single dates).
 * - If both endpoints have a time: exact span ("2 hours", "1 hour 30 minutes", "3 days 2 hours").
 * - Otherwise: inclusive calendar-day count ("21 days", "1 day").
 */
export function formatDuration(r: ParseResult): string | undefined {
  if (r.kind !== "range" || !r.end) return undefined;
  let { start, end } = r;
  // A reversed range is treated as the same span in forward order (as eventFromResult does).
  const reversed =
    start.hasTime && end.hasTime
      ? end.date.getTime() < start.date.getTime()
      : calendarDayDiff(start.date, end.date) < 0;
  if (reversed) [start, end] = [end, start];
  if (start.hasTime && end.hasTime) {
    // Whole calendar days first (so a DST change inside the span does not turn "2 days" into
    // "1 day 23 hours"), then the wall-clock remainder as elapsed time.
    let d = calendarDayDiff(start.date, end.date);
    const s = start.date;
    const shifted = (n: number) =>
      new Date(s.getFullYear(), s.getMonth(), s.getDate() + n, s.getHours(), s.getMinutes(), s.getSeconds(), s.getMilliseconds());
    if (d > 0 && shifted(d).getTime() > end.date.getTime()) d--;
    const remainderMinutes = Math.max(0, Math.round((end.date.getTime() - shifted(d).getTime()) / MS_MINUTE));
    let h = Math.floor(remainderMinutes / 60);
    const m = remainderMinutes % 60;
    if (h >= 24) {
      d += Math.floor(h / 24);
      h %= 24;
    }
    const parts: string[] = [];
    if (d) parts.push(plural(d, "day"));
    if (h) parts.push(plural(h, "hour"));
    if (m) parts.push(plural(m, "minute"));
    return parts.length ? parts.join(" ") : "0 minutes";
  }
  const days = calendarDayDiff(start.date, end.date) + 1;
  return plural(Math.max(days, 0), "day");
}

/** "2026-12-18" if !hasTime, else local ISO 8601 with offset "2026-12-18T15:00:00-05:00". Locale-independent. */
export function toISO(m: Moment): string {
  const d = m.date;
  const date = `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  if (!m.hasTime) return date;
  return `${date}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${offsetString(d)}`;
}

const RFC2822_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const RFC2822_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** RFC 2822 date-time in local time: "Fri, 18 Dec 2026 15:00:00 -0500". */
export function toRFC2822(d: Date): string {
  return (
    `${RFC2822_DAYS[d.getDay()]}, ${pad(d.getDate())} ${RFC2822_MONTHS[d.getMonth()]} ${d.getFullYear()} ` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())} ${offsetString(d, "")}`
  );
}

const unix = (d: Date): string => String(Math.floor(d.getTime() / 1000));

/** Copyable representations of a result, most useful first. */
export function copyFormats(r: ParseResult, now: Date): { label: string; value: string }[] {
  const out: { label: string; value: string }[] = [];
  out.push({ label: "Human Readable", value: formatResultTitle(r) });

  if (r.kind === "range" && r.end) {
    out.push({ label: "ISO 8601 Range", value: `${toISO(r.start)}/${toISO(r.end)}` });
    out.push({ label: "ISO 8601 Start", value: toISO(r.start) });
    out.push({ label: "ISO 8601 End", value: toISO(r.end) });
    out.push({ label: "Unix Timestamp (Start)", value: unix(r.start.date) });
    out.push({ label: "Unix Timestamp (End)", value: unix(r.end.date) });
    out.push({ label: "RFC 2822 (Start)", value: toRFC2822(r.start.date) });
    out.push({ label: "RFC 2822 (End)", value: toRFC2822(r.end.date) });
    out.push({ label: "Days From Now (Start)", value: String(calendarDayDiff(now, r.start.date)) });
    out.push({ label: "Days From Now (End)", value: String(calendarDayDiff(now, r.end.date)) });
    const duration = formatDuration(r);
    if (duration) out.push({ label: "Duration", value: duration });
  } else {
    out.push({ label: "ISO 8601", value: toISO(r.start) });
    out.push({ label: "Unix Timestamp", value: unix(r.start.date) });
    out.push({ label: "RFC 2822", value: toRFC2822(r.start.date) });
    out.push({ label: "Days From Now", value: String(calendarDayDiff(now, r.start.date)) });
  }
  out.push({ label: "Relative", value: formatRelative(r, now) });
  return out;
}
