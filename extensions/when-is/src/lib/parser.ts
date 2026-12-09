// Natural-language date parser. Pure: no Vicinae imports.
//
// Architecture
//   tokenize()      : normalise text into lowercase word tokens ("the" dropped, punctuation stripped,
//                     range dashes split off while keeping ISO dates / hyphenated number words intact)
//   parseExpr       : range layer  ∪  single-date layer
//   parseRange      : connectors (from/between … to/until/through/and/-/->), "A for N units",
//                     "for N units starting A", "until B", time ranges ("tomorrow 2pm to 4pm", "friday 9-5")
//   parseSingle     : core phrase optionally combined with a clock time (prefix or suffix)
//   parseCore       : atoms — anchors, weekdays, offsets, periods, boundaries, ordinal weekday of month,
//                     "next/past N units", with chrono-node as fallback for absolute dates
// Every grammar function matches a complete token slice and returns all interpretations (Val[]),
// recursing on strictly smaller sub-slices; results are memoised per call.
// All arithmetic is calendar-aware in local time (no fixed 24h steps), except minute/hour offsets
// which are true elapsed time.

import * as chrono from "chrono-node";
import { isNumberToken, parseNumber, parseOrdinal, readNumber, readOrdinal } from "./numbers";

export type Granularity = "minute" | "hour" | "day" | "week" | "month" | "year";

export interface Moment {
  date: Date;
  hasTime: boolean;
}

export interface ParseResult {
  kind: "date" | "range";
  start: Moment;
  end?: Moment;
  granularity: Granularity;
  matchedText: string;
  description: string;
  source: "grammar" | "chrono";
  confidence: number;
}

export interface ParseOptions {
  now?: Date;
  weekStartsOn?: 0 | 1;
  nextWeekday?: "upcoming" | "following-week";
}

// ---------------------------------------------------------------------------------------------
// Date helpers (local time, calendar aware)

const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}
function addDays(d: Date, n: number): Date {
  return new Date(
    d.getFullYear(),
    d.getMonth(),
    d.getDate() + n,
    d.getHours(),
    d.getMinutes(),
    d.getSeconds(),
    d.getMilliseconds(),
  );
}
function daysInMonth(y: number, m: number): number {
  return new Date(y, m + 1, 0).getDate();
}
/** Add months, clamping the day to the target month's length (Jan 31 + 1 month = Feb 28/29). */
function addMonths(d: Date, n: number): Date {
  const total = d.getFullYear() * 12 + d.getMonth() + n;
  const y = Math.floor(total / 12);
  const m = total - y * 12;
  const day = Math.min(d.getDate(), daysInMonth(y, m));
  return new Date(y, m, day, d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
}
function addBusinessDays(d: Date, n: number): Date {
  const step = n < 0 ? -1 : 1;
  let left = Math.abs(n);
  let cur = d;
  while (left > 0) {
    cur = addDays(cur, step);
    const wd = cur.getDay();
    if (wd !== 0 && wd !== 6) left--;
  }
  return cur;
}
function startOfWeek(d: Date, ws: 0 | 1): Date {
  const s = startOfDay(d);
  return addDays(s, -((s.getDay() - ws + 7) % 7));
}
function atTime(d: Date, h: number, m: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m);
}
/** First occurrence of weekday strictly after base, then n-1 weeks further. */
function nthAfter(base: Date, wd: number, n: number): Date {
  const b = startOfDay(base);
  const delta = (wd - b.getDay() + 7) % 7 || 7;
  return addDays(b, delta + 7 * (n - 1));
}
function nthBefore(base: Date, wd: number, n: number): Date {
  const b = startOfDay(base);
  const delta = (b.getDay() - wd + 7) % 7 || 7;
  return addDays(b, -delta - 7 * (n - 1));
}
function onOrAfter(base: Date, wd: number): Date {
  const b = startOfDay(base);
  return addDays(b, (wd - b.getDay() + 7) % 7);
}
function cmpMoments(a: Moment, b: Moment): number {
  if (a.hasTime && b.hasTime) return a.date.getTime() - b.date.getTime();
  return startOfDay(a.date).getTime() - startOfDay(b.date).getTime();
}
function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]!);
}
const LC_WORDS = new Set(["This", "Next", "Last", "Today", "Tomorrow", "Yesterday", "Tonight", "Now", "In", "From", "End", "Start", "Middle", "The", "Past", "Year", "Week"]);
/** lower-case a leading descriptive word for embedding ("Next week" -> "next week"), keep proper names */
function lc(s: string): string {
  const w = s.split(" ", 1)[0]!;
  return LC_WORDS.has(w) ? w.toLowerCase() + s.slice(w.length) : s;
}
function fmtDateText(m: Moment): string {
  const d = m.date;
  const base = `${MONTH_NAMES[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  return m.hasTime ? `${base} at ${fmtClock(d.getHours(), d.getMinutes())}` : base;
}
function fmtClock(h: number, m: number): string {
  const ap = h < 12 ? "AM" : "PM";
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${hh}:${String(m).padStart(2, "0")} ${ap}`;
}

// ---------------------------------------------------------------------------------------------
// Internal value

interface Val {
  kind: "date" | "range";
  start: Moment;
  end?: Moment;
  granularity: Granularity;
  description: string;
  conf: number;
  /** pure clock time with no date words ("5pm") */
  timeOnly?: boolean;
  /** how to roll this value forward when it is a range end earlier than the start */
  roll?: "week" | "year";
  /** a calendar period (week/month/year/weekend) */
  period?: boolean;
  /** produced directly by chrono-node */
  chrono?: boolean;
  /** relative calendar period/boundary ("end of the year", "next month"): may be re-anchored to a range start */
  rel?: boolean;
  /** only valid as a reading of the whole input, never as a partial match ("fifth monday" inside "fifth monday of february") */
  wholeOnly?: boolean;
}

/** Rewrite a value's description after its date moved to another year. */
function reYear(v: Val, m: Moment, oldYear: number): string {
  if (v.chrono) return fmtDateText(m);
  return v.description.replace(String(oldYear), String(m.date.getFullYear()));
}

/** A usable calendar date (not NaN, 4-digit year so ISO/ICS output stays valid). */
function validDate(d: Date): boolean {
  const t = d.getTime();
  if (Number.isNaN(t)) return false;
  const y = d.getFullYear();
  return y >= 1 && y <= 9999;
}

const dayM = (d: Date): Moment => ({ date: startOfDay(d), hasTime: false });
const timeM = (d: Date): Moment => ({ date: d, hasTime: true });
function timeGran(d: Date): Granularity {
  return d.getMinutes() || d.getSeconds() ? "minute" : "hour";
}
function dateVal(d: Date, description: string, extra: Partial<Val> = {}): Val {
  return { kind: "date", start: dayM(d), granularity: "day", description, conf: 1, ...extra };
}
function rangeVal(s: Moment, e: Moment, granularity: Granularity, description: string, extra: Partial<Val> = {}): Val {
  return { kind: "range", start: s, end: e, granularity, description, conf: 1, ...extra };
}

interface Ctx {
  now: Date;
  today: Date;
  ws: 0 | 1;
  nextWeekday: "upcoming" | "following-week";
  memo: Map<string, Val[]>;
}

function memo(ctx: Ctx, key: string, fn: () => Val[]): Val[] {
  const hit = ctx.memo.get(key);
  if (hit) return hit;
  ctx.memo.set(key, []); // guard against accidental cycles
  const v = fn();
  ctx.memo.set(key, v);
  return v;
}

// ---------------------------------------------------------------------------------------------
// Lexicon

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  weds: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};
const own = <T>(o: Record<string, T>, k: string | undefined): T | undefined =>
  k !== undefined && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined;

function weekday(tok: string | undefined): number | undefined {
  return own(WEEKDAYS, tok);
}
/** weekday allowing plural ("fridays") */
function weekdayAny(tok: string | undefined): number | undefined {
  const w = weekday(tok);
  if (w !== undefined || tok === undefined) return w;
  if (tok.endsWith("s") && tok.length > 6) {
    const s = tok.slice(0, -1);
    const v = own(WEEKDAYS, s);
    if (v !== undefined && s.endsWith("day")) return v;
  }
  return undefined;
}

const MONTHS: Record<string, number> = {
  january: 0,
  jan: 0,
  february: 1,
  feb: 1,
  march: 2,
  mar: 2,
  april: 3,
  apr: 3,
  may: 4,
  june: 5,
  jun: 5,
  july: 6,
  jul: 6,
  august: 7,
  aug: 7,
  september: 8,
  sep: 8,
  sept: 8,
  october: 9,
  oct: 9,
  november: 10,
  nov: 10,
  december: 11,
  dec: 11,
};

const MOD_OFFSET: Record<string, number> = {
  this: 0,
  current: 0,
  next: 1,
  coming: 1,
  upcoming: 1,
  following: 1,
  last: -1,
  previous: -1,
  past: -1,
  prior: -1,
};

type Unit = "second" | "minute" | "hour" | "day" | "week" | "fortnight" | "month" | "year" | "bday";
const UNITS: Record<string, Unit> = {
  second: "second",
  seconds: "second",
  sec: "second",
  secs: "second",
  minute: "minute",
  minutes: "minute",
  min: "minute",
  mins: "minute",
  hour: "hour",
  hours: "hour",
  hr: "hour",
  hrs: "hour",
  day: "day",
  days: "day",
  week: "week",
  weeks: "week",
  wk: "week",
  wks: "week",
  fortnight: "fortnight",
  fortnights: "fortnight",
  month: "month",
  months: "month",
  mo: "month",
  mos: "month",
  year: "year",
  years: "year",
  yr: "year",
  yrs: "year",
  workday: "bday",
  workdays: "bday",
  weekday: "bday",
  weekdays: "bday",
  businessday: "bday",
  businessdays: "bday",
};
const SUB_DAY = new Set<Unit>(["second", "minute", "hour"]);
const UNIT_LABEL: Record<Unit, [string, string]> = {
  second: ["second", "seconds"],
  minute: ["minute", "minutes"],
  hour: ["hour", "hours"],
  day: ["day", "days"],
  week: ["week", "weeks"],
  fortnight: ["fortnight", "fortnights"],
  month: ["month", "months"],
  year: ["year", "years"],
  bday: ["business day", "business days"],
};

const CONNECTORS = new Set(["to", "until", "till", "til", "through", "thru", "-", "->", "and"]);
const RANGE_OPENERS = new Set(["from", "between", "starting", "beginning", "since"]);

const TOD: Record<string, [number, number, string]> = {
  noon: [12, 0, "noon"],
  midday: [12, 0, "noon"],
  midnight: [0, 0, "midnight"],
  morning: [9, 0, "morning"],
  afternoon: [15, 0, "afternoon"],
  evening: [18, 0, "evening"],
  night: [20, 0, "night"],
};

// ---------------------------------------------------------------------------------------------
// Tokenizer

export function tokenize(input: string): string[] {
  let s = ` ${input.toLowerCase()} `;
  s = s.replace(/[–—]/g, " - ");
  s = s.replace(/([ap])\.\s?m\b\.?/g, "$1m");
  s = s.replace(/o['’]\s?clock/g, "oclock");
  s = s.replace(/['’]/g, "");
  s = s.replace(/@/g, " at ");
  s = s.replace(/->|→/g, " \u0002 ");
  s = s.replace(/\+/g, " + ");
  const prot: string[] = [];
  s = s.replace(/\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}-\d{1,2}-\d{2,4}\b/g, (m) => {
    prot.push(m);
    return ` \u0000${prot.length - 1}\u0000 `;
  });
  s = s.replace(/([a-z])-(?=[a-z])/g, "$1\u0001");
  s = s.replace(/-/g, " - ");
  s = s.replace(/\u0001/g, "-").replace(/\u0002/g, "->");
  // decimals: ".5 hours" -> "0.5 hours", "2,5 hours" -> "2.5 hours" (comma decimal only before a unit word)
  s = s.replace(/(\s)\.(\d)/g, (_m, sp: string, d: string) => `${sp}0.${d}`);
  s = s.replace(/(\d),(\d+)(?=\s*([a-z]+))/g, (m, a: string, b: string, w: string) => (own(UNITS, w) ? `${a}.${b}` : m));
  s = s.replace(/[,;!?"()[\]{}]/g, " ");
  s = s.replace(/\.(?!\d)|(?<!\d)\./g, " ");
  const out: string[] = [];
  for (const raw of s.split(/\s+/)) {
    if (!raw) continue;
    const p = /^\u0000(\d+)\u0000$/.exec(raw);
    if (p) {
      out.push(prot[Number(p[1])]!);
      continue;
    }
    if (raw.includes("-") && raw !== "-" && raw !== "->" && !isNumberToken(raw)) {
      const parts = raw.split("-").filter(Boolean);
      // "wed-fri" is a weekday range: keep the dash as a connector
      if (parts.length === 2 && parts.every((x) => weekday(x) !== undefined)) out.push(parts[0]!, "-", parts[1]!);
      else out.push(...parts);
      continue;
    }
    out.push(raw);
  }
  // normalise "business day(s)" etc into single unit tokens, drop "the"
  const res: string[] = [];
  for (let i = 0; i < out.length; i++) {
    const t = out[i]!;
    const n = out[i + 1];
    if ((t === "business" || t === "working" || t === "work") && (n === "day" || n === "days")) {
      res.push(n === "day" ? "businessday" : "businessdays");
      i++;
      continue;
    }
    if (t === "the") continue;
    res.push(t);
  }
  return res;
}

const PREFIXES: string[][] = [
  ["when", "is"],
  ["whens"],
  ["what", "is"],
  ["whats"],
  ["what", "day", "is"],
  ["what", "date", "is"],
  ["date", "of"],
];

function stripPrefix(t: string[]): string[] {
  for (const p of PREFIXES) {
    if (t.length > p.length && p.every((w, i) => t[i] === w)) return t.slice(p.length);
  }
  return t;
}

// ---------------------------------------------------------------------------------------------
// Durations

interface Part {
  n: number;
  unit: Unit;
}
interface Dur {
  parts: Part[];
  end: number;
  implicit: boolean;
}

function readUnit(t: string[], j: number): { unit: Unit; end: number } | undefined {
  const u = own(UNITS, t[j]);
  return u ? { unit: u, end: j + 1 } : undefined;
}

function readPart(t: string[], j: number, implicit: boolean): (Part & { end: number; implicit: boolean }) | undefined {
  if (t[j] === "half" && (t[j + 1] === "an" || t[j + 1] === "a") && t[j + 2] === "hour") {
    return { n: 30, unit: "minute", end: j + 3, implicit: false };
  }
  const num = readNumber(t, j);
  if (num) {
    const u = readUnit(t, num.end);
    if (u) {
      if (!SUB_DAY.has(u.unit) && !Number.isInteger(num.value)) return undefined;
      // "an hour and a half"
      if (t[u.end] === "and" && t[u.end + 1] === "a" && t[u.end + 2] === "half" && num.value === 1) {
        if (u.unit === "hour") return { n: 90, unit: "minute", end: u.end + 3, implicit: false };
      }
      return { n: num.value, unit: u.unit, end: u.end, implicit: false };
    }
  }
  if (implicit) {
    const tok = t[j];
    const u = readUnit(t, j);
    if (u && tok && !tok.endsWith("s")) return { n: 1, unit: u.unit, end: u.end, implicit: true };
  }
  return undefined;
}

/** All durations starting at index i (one per possible stopping point). */
function readDurations(t: string[], i: number, implicit: boolean): Dur[] {
  const out: Dur[] = [];
  const first = readPart(t, i, implicit);
  if (!first) return out;
  const parts: Part[] = [{ n: first.n, unit: first.unit }];
  out.push({ parts: [...parts], end: first.end, implicit: first.implicit });
  let k = first.end;
  for (;;) {
    let next = readPart(t, k, false);
    if (!next && t[k] === "and") next = readPart(t, k + 1, false);
    if (!next) break;
    parts.push({ n: next.n, unit: next.unit });
    k = next.end;
    out.push({ parts: [...parts], end: k, implicit: false });
  }
  return out;
}

function durText(parts: Part[]): string {
  return parts
    .map((p) => {
      const [one, many] = UNIT_LABEL[p.unit];
      return `${p.n} ${p.n === 1 ? one : many}`;
    })
    .join(" ");
}

function applyParts(base: Moment, parts: Part[], sign: 1 | -1): Moment {
  const sub = parts.some((p) => SUB_DAY.has(p.unit));
  let d = new Date(base.date.getTime());
  for (const p of parts) {
    const n = p.n * sign;
    switch (p.unit) {
      case "second":
        d = new Date(d.getTime() + n * 1000);
        break;
      case "minute":
        d = new Date(d.getTime() + Math.round(n * 60_000));
        break;
      case "hour":
        d = new Date(d.getTime() + Math.round(n * 3_600_000));
        break;
      case "day":
        d = addDays(d, n);
        break;
      case "week":
        d = addDays(d, 7 * n);
        break;
      case "fortnight":
        d = addDays(d, 14 * n);
        break;
      case "month":
        d = addMonths(d, n);
        break;
      case "year":
        d = addMonths(d, 12 * n);
        break;
      case "bday":
        d = addBusinessDays(d, n);
        break;
    }
  }
  const hasTime = base.hasTime || sub;
  return { date: hasTime ? d : startOfDay(d), hasTime };
}

function granFor(parts: Part[], m: Moment): Granularity {
  if (!m.hasTime) return "day";
  if (parts.some((p) => p.unit === "minute" || p.unit === "second")) return "minute";
  if (parts.some((p) => p.unit === "hour")) return timeGran(m.date);
  return timeGran(m.date);
}

// ---------------------------------------------------------------------------------------------
// Times

interface TimeTok {
  h: number;
  m: number;
  mer?: "am" | "pm";
  /** 1..12 without meridiem: could be am or pm */
  ambiguous: boolean;
  /** bare number (no colon/meridiem/oclock) */
  bare: boolean;
  /** single-time heuristics allowed ("at 5" -> 17:00) */
  guess: boolean;
  /** time of day word */
  word?: string;
}

function parseTime(t: string[], allowBare: boolean): TimeTok[] {
  let i = 0;
  let hadAt = false;
  if (t[0] === "at" || t[0] === "around") {
    hadAt = true;
    i = 1;
  }
  if (t[i] === "in" && own(TOD, t[i + 1]) && t.length === i + 2) i++;
  const rest = t.slice(i);
  if (!rest.length) return [];
  if (rest.length === 1) {
    const w = own(TOD, rest[0]);
    if (w) return [{ h: w[0], m: w[1], ambiguous: false, bare: false, guess: false, word: w[2] }];
  }
  // "half past 3", "quarter past noon", "quarter to 5"
  if ((rest[0] === "half" || rest[0] === "quarter") && ["past", "after", "to", "til", "before"].includes(rest[1] ?? "") && rest.length > 2) {
    const delta = rest[0] === "half" ? 30 : 15;
    if (delta === 30 && rest[1] !== "past" && rest[1] !== "after") return [];
    const sign = rest[1] === "past" || rest[1] === "after" ? 1 : -1;
    const out: TimeTok[] = [];
    for (const inner of parseTime(rest.slice(2), true)) {
      if (inner.m !== 0 || (inner.word && inner.word !== "noon" && inner.word !== "midnight")) continue;
      const [h0] = resolveSingle({ ...inner, guess: true });
      const mins = (h0 * 60 + sign * delta + 1440) % 1440;
      out.push({ h: Math.floor(mins / 60), m: mins % 60, ambiguous: false, bare: false, guess: true });
    }
    return out;
  }
  if (rest.length > 2) return [];
  const tok = rest[0]!;
  const suffix = rest[1];
  let h: number;
  let m = 0;
  let mer: "am" | "pm" | undefined;
  let colon = false;
  let h24 = false;
  let dot = false;
  // "10:30", "10.30am" (dot only after "at" or with am/pm), "1030" / "0930" (24h), "930am"
  const mt = /^(\d{1,2})(?:([:.])(\d{2}))?(am|pm|a|p|h)?$/.exec(tok) ?? /^(\d{1,2})()(\d{2})(am|pm|a|p|h)?$/.exec(tok);
  if (mt) {
    h = Number(mt[1]);
    if (mt[3] !== undefined) {
      m = Number(mt[3]);
      colon = true;
      dot = mt[2] === ".";
    }
    const s = mt[4];
    if (s === "h") h24 = true;
    else if (s) mer = s.startsWith("a") ? "am" : "pm";
    if (/^0\d/.test(mt[1]!)) h24 = true;
    if (mt[2] === "") {
      // compact digits: 4 digits are 24h ("1030"), 3 digits need am/pm or "at"; never a year ("2026")
      if (!mer && !hadAt && (tok.length < 4 || /^(19|20)\d\d/.test(tok))) return [];
      if (!mer) h24 = true;
    }
    if (dot && !hadAt && !mer && suffix !== "am" && suffix !== "pm") return [];
  } else {
    const v = parseNumber(tok);
    if (v === undefined || !Number.isInteger(v) || tok === "a" || tok === "an") return [];
    h = v;
  }
  let oclock = false;
  if (suffix !== undefined) {
    if (mer) return [];
    if (suffix === "am" || suffix === "pm") mer = suffix;
    else if (suffix === "oclock") oclock = true;
    else return [];
  }
  if (mer) {
    if (h < 1 || h > 12) return [];
  } else if (h > 23) return [];
  if (m > 59) return [];
  const ambiguous = !mer && !h24 && h >= 1 && h <= 12;
  const bare = !mer && !colon && !oclock && !h24;
  if (bare && !hadAt && !allowBare) return [];
  if (!mt && !mer && !oclock && !hadAt && !allowBare) return [];
  return [{ h, m, mer, ambiguous, bare, guess: hadAt || oclock }];
}

function to24(h: number, mer: "am" | "pm"): number {
  return (h % 12) + (mer === "pm" ? 12 : 0);
}

function resolveSingle(tt: TimeTok): [number, number] {
  if (tt.mer) return [to24(tt.h, tt.mer), tt.m];
  if (tt.guess && tt.ambiguous) return [tt.h === 12 ? 12 : tt.h <= 6 ? tt.h + 12 : tt.h, tt.m];
  return [tt.h, tt.m];
}

function timeLabel(tt: TimeTok): string {
  if (tt.word) return tt.word === "noon" || tt.word === "midnight" ? tt.word : `in the ${tt.word}`;
  const [h, m] = resolveSingle(tt);
  return fmtClock(h, m);
}

/** Resolve a time pair (e.g. "9-5", "2-4pm") into minutes since midnight. */
function resolvePair(a: TimeTok, b: TimeTok): [number, number] {
  const mins = (h: number, m: number) => h * 60 + m;
  let h1: number;
  let h2: number;
  if (a.mer) h1 = to24(a.h, a.mer);
  else h1 = a.h;
  if (b.mer) h2 = to24(b.h, b.mer);
  else h2 = b.h;
  if (a.mer && !b.mer && b.ambiguous) {
    const c = to24(b.h, a.mer);
    h2 = mins(c, b.m) > mins(h1, a.m) ? c : to24(b.h, "pm");
  } else if (!a.mer && b.mer && a.ambiguous) {
    const c = to24(a.h, b.mer);
    h1 = mins(c, a.m) < mins(h2, b.m) ? c : to24(a.h, "am");
  } else if (!a.mer && !b.mer) {
    if (a.ambiguous && b.ambiguous) {
      if (h1 < 7) h1 += 12;
      if (mins(h2, b.m) <= mins(h1, a.m) && h2 < 12) h2 += 12;
    } else if (a.ambiguous) {
      const cands = [a.h % 12, (a.h % 12) + 12].filter((c) => mins(c, a.m) < mins(h2, b.m));
      if (cands.length) h1 = cands[cands.length - 1]!;
    } else if (b.ambiguous) {
      const cands = [b.h % 12, (b.h % 12) + 12].filter((c) => mins(c, b.m) > mins(h1, a.m));
      if (cands.length) h2 = cands[0]!;
    }
  }
  return [mins(h1, a.m), mins(h2, b.m)];
}

// ---------------------------------------------------------------------------------------------
// Grammar: core atoms

function parseAnchor(t: string[], ctx: Ctx): Val[] {
  const j = t.join(" ");
  switch (j) {
    case "today":
    case "tod":
      return [dateVal(ctx.today, "Today")];
    case "tomorrow":
    case "tmrw":
    case "tmr":
    case "tomorow":
    case "tommorow":
    case "tommorrow":
      return [dateVal(addDays(ctx.today, 1), "Tomorrow")];
    case "yesterday":
      return [dateVal(addDays(ctx.today, -1), "Yesterday")];
    case "now":
    case "right now":
      return [{ kind: "date", start: timeM(ctx.now), granularity: "minute", description: "Now", conf: 1 }];
    case "tonight": {
      const d = atTime(ctx.today, 20, 0);
      const past = d.getTime() < ctx.now.getTime();
      return [
        { kind: "date", start: timeM(d), granularity: "hour", description: past ? "Tonight (8:00 PM has passed)" : "Tonight", conf: past ? 0.7 : 1 },
      ];
    }
    case "eod":
    case "end of day":
    case "end of business day":
    case "cob":
    case "close of business":
      return [{ kind: "date", start: timeM(atTime(ctx.today, 17, 0)), granularity: "hour", description: "End of the day (5:00 PM)", conf: 1 }];
    case "next businessday":
    case "following businessday":
      return [dateVal(addBusinessDays(ctx.today, 1), "Next business day")];
    case "previous businessday":
    case "last businessday":
      return [dateVal(addBusinessDays(ctx.today, -1), "Previous business day")];
  }
  const hol = own(HOLIDAYS, j);
  if (hol) {
    const [mo, dd, name] = hol;
    let d = new Date(ctx.today.getFullYear(), mo, dd);
    if (d < ctx.today) d = new Date(ctx.today.getFullYear() + 1, mo, dd);
    return [dateVal(d, `${name} ${d.getFullYear()}`, { roll: "year" })];
  }
  return [];
}

/** Fixed-date holidays: next occurrence on/after today. */
const HOLIDAYS: Record<string, [number, number, string]> = {
  christmas: [11, 25, "Christmas"],
  xmas: [11, 25, "Christmas"],
  "christmas day": [11, 25, "Christmas"],
  "christmas eve": [11, 24, "Christmas Eve"],
  "boxing day": [11, 26, "Boxing Day"],
  "new years eve": [11, 31, "New Year's Eve"],
  "new years": [0, 1, "New Year's Day"],
  "new years day": [0, 1, "New Year's Day"],
  "new year": [0, 1, "New Year's Day"],
  halloween: [9, 31, "Halloween"],
  valentines: [1, 14, "Valentine's Day"],
  "valentines day": [1, 14, "Valentine's Day"],
};

/** Resolve a base phrase "now"/"today"/<date> into date Vals. */
function baseVals(x: string[], ctx: Ctx): Val[] {
  if (x.length === 1 && (x[0] === "now" || x[0] === "today")) return [dateVal(ctx.today, "today")];
  const out: Val[] = [];
  for (const v of parseSingle(x, ctx)) {
    if (v.kind !== "date") continue;
    // An absolute date without a year that was pushed into the future ("jan 31" in February) is, as the
    // base of an offset ("a month after jan 31"), most likely the nearest occurrence, i.e. the recent one.
    if (v.roll === "year" && v.start.date > ctx.today) {
      const prevDate = addMonths(v.start.date, -12);
      const dist = (d: Date) => Math.abs(d.getTime() - ctx.now.getTime());
      if (dist(prevDate) < dist(v.start.date)) {
        const prev: Moment = { ...v.start, date: prevDate };
        out.push({ ...v, start: prev, description: reYear(v, prev, v.start.date.getFullYear()) }, { ...v, conf: v.conf * 0.6 });
        continue;
      }
    }
    out.push(v);
  }
  return out;
}

function parseWeekday(t: string[], ctx: Ctx): Val[] {
  const n = t.length;
  const out: Val[] = [];
  const today = ctx.today;
  const t0 = t[0];
  const t1 = t[1];

  if (n === 1) {
    const wd = weekday(t0);
    if (wd !== undefined) {
      const d = onOrAfter(today, wd);
      out.push(dateVal(d, d.getTime() === today.getTime() ? `${DAY_NAMES[wd]} (today)` : `This coming ${DAY_NAMES[wd]}`, { roll: "week" }));
    }
  }
  // "coming friday" / "this coming friday": a future day, so strictly after today (today stays an alternative)
  const coming = (wd: number) => {
    out.push(dateVal(nthAfter(today, wd, 1), `This coming ${DAY_NAMES[wd]}`, { roll: "week" }));
    if (today.getDay() === wd) out.push(dateVal(today, `${DAY_NAMES[wd]} (today)`, { roll: "week", conf: 0.5 }));
  };
  if (n === 3 && t0 === "this" && (t1 === "coming" || t1 === "upcoming") && weekday(t[2]) !== undefined) coming(weekday(t[2])!);
  if (n === 2) {
    const wd = weekday(t1);
    if (wd !== undefined) {
      if (t0 === "coming" || t0 === "upcoming") coming(wd);
      else if (t0 === "this") {
        const d = onOrAfter(today, wd);
        out.push(dateVal(d, d.getTime() === today.getTime() ? `This ${DAY_NAMES[wd]} (today)` : `This coming ${DAY_NAMES[wd]}`, { roll: "week" }));
      } else if (t0 === "next") {
        const upcoming = nthAfter(today, wd, 1);
        const following = addDays(startOfWeek(today, ctx.ws), 7 + ((wd - ctx.ws + 7) % 7));
        const up = dateVal(upcoming, `Next ${DAY_NAMES[wd]} (the upcoming one)`, { roll: "week" });
        const fw = dateVal(following, `${DAY_NAMES[wd]} of next week`, { roll: "week" });
        if (ctx.nextWeekday === "following-week") out.push(fw, { ...up, conf: 0.6 });
        else out.push(up, { ...fw, conf: 0.6 });
      } else if (t0 === "last" || t0 === "previous" || t0 === "past") {
        out.push(dateVal(nthBefore(today, wd, 1), `Last ${DAY_NAMES[wd]}`));
        const lastWeek = addDays(startOfWeek(today, ctx.ws), -7 + ((wd - ctx.ws + 7) % 7));
        out.push(dateVal(lastWeek, `${DAY_NAMES[wd]} of last week`, { conf: 0.5 }));
      }
    }
  }
  if (n === 3) {
    const wd = weekday(t0);
    if (wd !== undefined && t1 === "after" && t[2] === "next") {
      out.push(dateVal(nthAfter(today, wd, 2), `${DAY_NAMES[wd]} after next`));
    }
    if (wd !== undefined && t1 === "before" && t[2] === "last") {
      out.push(dateVal(nthBefore(today, wd, 2), `${DAY_NAMES[wd]} before last`));
    }
  }

  // "in N fridays"
  if (t0 === "in") {
    const num = readNumber(t, 1);
    if (num && num.end === n - 1 && Number.isInteger(num.value) && num.value >= 1) {
      const wd = weekdayAny(t[n - 1]);
      if (wd !== undefined) {
        out.push(dateVal(nthAfter(today, wd, num.value), `${ordinal(num.value)} ${DAY_NAMES[wd]} after today`));
      }
    }
  }

  // "friday in 2 weeks" / "in 2 weeks on friday": that weekday in the week N weeks from now
  const weekOf = (wd: number, parts: Part[]) => {
    if (parts.length !== 1 || (parts[0]!.unit !== "week" && parts[0]!.unit !== "fortnight")) return;
    const target = applyParts(dayM(today), parts, 1).date;
    const d = addDays(startOfWeek(target, ctx.ws), (wd - ctx.ws + 7) % 7);
    out.push(dateVal(d, `${DAY_NAMES[wd]} of the week ${durText(parts)} from now`));
  };
  if (n >= 4 && weekday(t0) !== undefined && t1 === "in") {
    for (const d of readDurations(t, 2, false)) if (d.end === n) weekOf(weekday(t0)!, d.parts);
  }
  if (n >= 4 && t0 === "in" && weekday(t[n - 1]) !== undefined) {
    const stop = t[n - 2] === "on" ? n - 2 : n - 1;
    for (const d of readDurations(t, 1, false)) if (d.end === stop) weekOf(weekday(t[n - 1])!, d.parts);
  }

  // "N fridays from now / ago / after X / before X", also ordinal "2nd friday after today", "second friday"
  let num = readNumber(t, 0);
  let ordinalForm = false;
  if (!(num && weekdayAny(t[num.end]) !== undefined)) {
    const o = readOrdinal(t, 0);
    if (o && o.value <= 52 && weekday(t[o.end]) !== undefined) {
      num = o;
      ordinalForm = true;
    }
  }
  if (num && ordinalForm && num.end === n - 1 && num.value >= 1) {
    // bare "the second friday": the N-th occurrence strictly after today
    const wd = weekday(t[num.end])!;
    out.push(dateVal(nthAfter(today, wd, num.value), `${ordinal(num.value)} ${DAY_NAMES[wd]} after today`, { conf: 0.75, wholeOnly: true }));
  }
  if (num && Number.isInteger(num.value) && num.value >= 1 && num.end < n) {
    const wd = weekdayAny(t[num.end]);
    const rest = t.slice(num.end + 1);
    const k = num.value;
    if (wd !== undefined && rest.length) {
      const r0 = rest[0];
      if (rest.length === 1 && r0 === "ago") {
        out.push(dateVal(nthBefore(today, wd, k), `${ordinal(k)} ${DAY_NAMES[wd]} before today`));
      } else if ((r0 === "from" || r0 === "after" || r0 === "before") && rest.length > 1) {
        for (const b of baseVals(rest.slice(1), ctx)) {
          const base = b.start.date;
          const d = r0 === "before" ? nthBefore(base, wd, k) : nthAfter(base, wd, k);
          out.push(
            dateVal(d, `${ordinal(k)} ${DAY_NAMES[wd]} ${r0 === "before" ? "before" : "after"} ${lc(b.description)}`, {
              conf: b.conf,
            }),
          );
        }
      }
    }
  }

  // "friday after X" / "friday before X"
  if (n >= 3) {
    const wd = weekday(t0);
    if (wd !== undefined && (t1 === "after" || t1 === "before") && t[2] !== "next" && t[2] !== "last") {
      for (const b of baseVals(t.slice(2), ctx)) {
        const d = t1 === "before" ? nthBefore(b.start.date, wd, 1) : nthAfter(b.start.date, wd, 1);
        out.push(dateVal(d, `${DAY_NAMES[wd]} ${t1} ${lc(b.description)}`, { conf: b.conf * 0.9 }));
      }
    }
  }

  // "friday the 13th": the next date on/after today that is both that weekday and that day of the month
  const wd0 = weekday(t0);
  const dom = dayOrdinal(t1);
  if (wd0 !== undefined && dom !== undefined) {
    if (n === 2) {
      let s = new Date(today.getFullYear(), today.getMonth(), 1);
      for (let i = 0; i < 400; i++, s = addMonths(s, 1)) {
        if (dom > daysInMonth(s.getFullYear(), s.getMonth())) continue;
        const d = new Date(s.getFullYear(), s.getMonth(), dom);
        if (d < today || d.getDay() !== wd0) continue;
        out.push(dateVal(d, `Next ${DAY_NAMES[wd0]} the ${ordinal(dom)} (${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()})`));
        break;
      }
    } else {
      for (const v of parseDayOfMonth(t.slice(1), ctx)) {
        if (v.kind === "date" && v.start.date.getDay() === wd0) out.push({ ...v, description: `${DAY_NAMES[wd0]}, ${v.description}` });
      }
    }
  }

  // "friday of next week", "friday next week", "next week friday"
  if (n >= 2) {
    const pick = (p: Val, wd: number, conf: number) => {
      if (!p.period || p.granularity !== "week" || !p.end || p.description.includes("eekend")) return;
      const s = startOfDay(p.start.date);
      for (let i = 0; i < 7; i++) {
        const d = addDays(s, i);
        if (d.getDay() === wd) {
          out.push(dateVal(d, `${DAY_NAMES[wd]} of ${lc(p.description)}`, { conf }));
          return;
        }
      }
    };
    const wdFirst = weekday(t0);
    if (wdFirst !== undefined) {
      const rest = t1 === "of" || t1 === "in" ? t.slice(2) : t.slice(1);
      for (const p of parsePeriod(rest, ctx, false)) pick(p, wdFirst, p.conf);
    }
    const wdLast = weekday(t[n - 1]);
    if (wdLast !== undefined) {
      for (const p of parsePeriod(t.slice(0, n - 1), ctx, false)) pick(p, wdLast, p.conf);
    }
  }
  return out;
}

function parseOffset(t: string[], ctx: Ctx): Val[] {
  const n = t.length;
  const out: Val[] = [];
  const fromNow = (parts: Part[], sign: 1 | -1, desc: string): Val => {
    const sub = parts.some((p) => SUB_DAY.has(p.unit));
    const base: Moment = sub ? timeM(ctx.now) : dayM(ctx.today);
    const m = applyParts(base, parts, sign);
    return { kind: "date", start: m, granularity: granFor(parts, m), description: desc, conf: 1 };
  };

  if (t[0] === "in") {
    for (const d of readDurations(t, 1, false)) {
      if (d.end === n) out.push(fromNow(d.parts, 1, `In ${durText(d.parts)}`));
    }
  }

  for (const d of readDurations(t, 0, true)) {
    const rest = t.slice(d.end);
    const j = rest.join(" ");
    const txt = durText(d.parts);
    if (!d.implicit) {
      if (j === "ago" || j === "before now" || j === "back" || j === "earlier") {
        out.push(fromNow(d.parts, -1, `${txt} ago`));
        continue;
      }
      if (j === "from now" || j === "from today" || j === "later" || j === "hence" || j === "after now" || j === "from now on") {
        out.push(fromNow(d.parts, 1, `${txt} from now`));
        continue;
      }
    }
    const r0 = rest[0];
    // British "a week today", "a fortnight tomorrow", "two weeks friday": that long after the day
    if (
      rest.length === 1 &&
      d.parts.length === 1 &&
      (d.parts[0]!.unit === "week" || d.parts[0]!.unit === "fortnight") &&
      (r0 === "today" || r0 === "tomorrow" || weekday(r0) !== undefined)
    ) {
      for (const b of baseVals(rest, ctx)) {
        const m = applyParts(b.start, d.parts, 1);
        out.push({ kind: "date", start: m, granularity: "day", description: `${txt} after ${lc(b.description)}`, conf: b.conf * 0.9 });
      }
    }
    if ((r0 === "from" || r0 === "after" || r0 === "before") && rest.length > 1) {
      const sign = r0 === "before" ? -1 : 1;
      for (const b of baseVals(rest.slice(1), ctx)) {
        const m = applyParts(b.start, d.parts, sign);
        out.push({
          kind: "date",
          start: m,
          granularity: granFor(d.parts, m),
          description: `${txt} ${r0 === "before" ? "before" : "after"} ${lc(b.description)}`,
          conf: b.conf,
        });
      }
    }
  }

  // British "tomorrow week", "monday week": a week after that day
  if (n === 2 && (t[1] === "week" || t[1] === "fortnight") && (t[0] === "today" || t[0] === "tomorrow" || weekday(t[0]) !== undefined)) {
    const parts: Part[] = [{ n: 1, unit: t[1] === "week" ? "week" : "fortnight" }];
    for (const b of baseVals([t[0]!], ctx)) {
      const m = applyParts(b.start, parts, 1);
      out.push({ kind: "date", start: m, granularity: "day", description: `${durText(parts)} after ${lc(b.description)}`, conf: b.conf * 0.9 });
    }
  }

  // "<date> plus/+/minus <duration>"
  for (let i = 1; i < n - 1; i++) {
    const op = t[i];
    if (op !== "+" && op !== "plus" && op !== "minus") continue;
    const sign = op === "minus" ? -1 : 1;
    const durs = readDurations(t, i + 1, false).filter((d) => d.end === n);
    if (!durs.length) continue;
    for (const b of baseVals(t.slice(0, i), ctx)) {
      for (const d of durs) {
        const m = applyParts(b.start, d.parts, sign);
        out.push({
          kind: "date",
          start: m,
          granularity: granFor(d.parts, m),
          description: `${b.description} ${sign > 0 ? "plus" : "minus"} ${durText(d.parts)}`,
          conf: b.conf,
        });
      }
    }
  }
  return out;
}

type PeriodUnit = "week" | "month" | "year" | "weekend";
const PERIOD_UNITS: Record<string, PeriodUnit> = {
  week: "week",
  wk: "week",
  month: "month",
  year: "year",
  weekend: "weekend",
};

function periodVal(unit: PeriodUnit, off: number, ctx: Ctx, description: string): Val {
  const today = ctx.today;
  let s: Date;
  let e: Date;
  let gran: Granularity;
  switch (unit) {
    case "week":
      s = addDays(startOfWeek(today, ctx.ws), 7 * off);
      e = addDays(s, 6);
      gran = "week";
      break;
    case "month":
      s = new Date(today.getFullYear(), today.getMonth() + off, 1);
      e = new Date(s.getFullYear(), s.getMonth() + 1, 0);
      gran = "month";
      break;
    case "year":
      s = new Date(today.getFullYear() + off, 0, 1);
      e = new Date(today.getFullYear() + off, 11, 31);
      gran = "year";
      break;
    case "weekend": {
      const wd = today.getDay();
      const sat = wd === 0 ? addDays(today, -1) : addDays(today, 6 - wd);
      s = addDays(sat, 7 * off);
      e = addDays(s, 1);
      gran = "week";
      break;
    }
  }
  return rangeVal(dayM(s), dayM(e), gran, description, { period: true, rel: true });
}

function monthPeriod(y: number, m: number, description: string, roll?: "year"): Val {
  return rangeVal(dayM(new Date(y, m, 1)), dayM(new Date(y, m + 1, 0)), "month", description, {
    period: true,
    roll,
  });
}

const MOD_WORD: Record<number, string> = { [-1]: "Last", 0: "This", 1: "Next" };

function parsePeriod(t: string[], ctx: Ctx, allowBare: boolean): Val[] {
  if (!t.length) return [];
  return memo(ctx, `P${allowBare ? 1 : 0}:${t.join(" ")}`, () => {
    const n = t.length;
    const out: Val[] = [];
    const t0 = t[0]!;
    const t1 = t[1];
    const y = ctx.today.getFullYear();
    const cm = ctx.today.getMonth();

    if (n === 1) {
      const u = own(PERIOD_UNITS, t0);
      if (u === "weekend") out.push(periodVal("weekend", 0, ctx, "This weekend"));
      else if (u && allowBare) out.push(periodVal(u, 0, ctx, `This ${u}`));
      if (/^(19|20)\d\d$/.test(t0)) {
        const yy = Number(t0);
        out.push(rangeVal(dayM(new Date(yy, 0, 1)), dayM(new Date(yy, 11, 31)), "year", `Year ${yy}`, { period: true }));
      }
      const mo = own(MONTHS, t0);
      if (mo !== undefined) {
        const yy = mo >= cm ? y : y + 1;
        out.push(monthPeriod(yy, mo, `${MONTH_NAMES[mo]} ${yy}`, "year"));
      }
    }
    if (n === 2) {
      const off = own(MOD_OFFSET, t0);
      const u = own(PERIOD_UNITS, t1);
      if (off !== undefined && u) {
        if (u === "weekend" && off === 1) {
          const wd = ctx.today.getDay();
          const fw = periodVal("weekend", 1, ctx, "Next weekend (the one after this weekend)");
          if (wd === 5 || wd === 6 || wd === 0) {
            // Fri–Sun: "this weekend" is the current/imminent one, so "next weekend" can only be the following one
            out.push(fw);
          } else {
            const up = periodVal("weekend", 0, ctx, "Next weekend (the upcoming one)");
            if (ctx.nextWeekday === "following-week") out.push(fw, { ...up, conf: 0.6 });
            else out.push(up, { ...fw, conf: 0.6 });
          }
        } else {
          out.push(periodVal(u, off, ctx, `${MOD_WORD[off]} ${u}`));
        }
      }
      const mo = own(MONTHS, t1);
      if (off !== undefined && mo !== undefined) {
        let yy = y;
        if (off === 1) yy = mo > cm ? y : y + 1;
        else if (off === -1) yy = mo < cm ? y : y - 1;
        out.push(monthPeriod(yy, mo, `${MONTH_NAMES[mo]} ${yy}`));
      }
      const mo0 = own(MONTHS, t0);
      if (mo0 !== undefined && t1 && /^(19|20)\d\d$/.test(t1)) {
        out.push(monthPeriod(Number(t1), mo0, `${MONTH_NAMES[mo0]} ${t1}`));
      }
    }
    if (n === 3) {
      const u = own(PERIOD_UNITS, t0);
      if (u && t1 === "after" && t[2] === "next") out.push(periodVal(u, 2, ctx, `The ${u} after next`));
      if (u && t1 === "before" && t[2] === "last") out.push(periodVal(u, -2, ctx, `The ${u} before last`));
    }
    if ((t0 === "in" || t0 === "during") && n > 1) {
      out.push(...parsePeriod(t.slice(1), ctx, false).map((v) => ({ ...v, conf: v.conf * 0.95 })));
    }
    return out;
  });
}

function parseBoundary(t: string[], ctx: Ctx): Val[] {
  const out: Val[] = [];
  let which: "end" | "start" | "mid" | undefined;
  let rest: string[];
  const t0 = t[0];
  const abbrev: Record<string, string> = { eow: "week", eom: "month", eoy: "year" };
  const ab = own(abbrev, t0);
  if (ab && t.length === 1) {
    which = "end";
    rest = [ab];
  } else {
    if (t0 === "end") which = "end";
    else if (t0 === "beginning" || t0 === "start") which = "start";
    else if (t0 === "mid" || t0 === "middle") which = "mid";
    else return out;
    rest = t.slice(1);
    if (rest[0] === "of") rest = rest.slice(1);
  }
  for (const p of parsePeriod(rest, ctx, true)) {
    if (!p.end) continue;
    let d: Date;
    let label: string;
    if (which === "end") {
      d = p.end.date;
      label = "End";
    } else if (which === "start") {
      d = p.start.date;
      label = "Start";
    } else {
      label = "Middle";
      const s = p.start.date;
      if (p.granularity === "month") d = new Date(s.getFullYear(), s.getMonth(), 15);
      else if (p.granularity === "year") d = new Date(s.getFullYear(), 6, 1);
      else {
        d = s;
        for (let i = 0; i < 7; i++) {
          const c = addDays(s, i);
          if (c.getDay() === 3 && c <= p.end.date) {
            d = c;
            break;
          }
        }
      }
    }
    out.push(dateVal(d, `${label} of ${lc(p.description)}`, { conf: p.conf, rel: p.rel }));
  }
  return out;
}

function parseOrdinalWeekday(t: string[], ctx: Ctx): Val[] {
  const out: Val[] = [];
  if (t.length < 3) return out;
  const t0 = t[0]!;
  let k: number | undefined;
  if (t0 === "last" || t0 === "final") k = -1;
  else k = parseOrdinal(t0);
  if (k === undefined || k === 0 || k > 5) return out;
  const wd = weekday(t[1]);
  if (wd === undefined) return out;
  const m = t[2] === "of" || t[2] === "in" ? t.slice(3) : t.slice(2);
  const compute = (s: Date): Date | undefined => {
    if (k === -1) {
      const e = new Date(s.getFullYear(), s.getMonth() + 1, 0);
      return addDays(e, -((e.getDay() - wd + 7) % 7));
    }
    const d = addDays(s, ((wd - s.getDay() + 7) % 7) + 7 * (k! - 1));
    return d.getMonth() === s.getMonth() ? d : undefined;
  };
  for (const p of parsePeriod(m, ctx, true)) {
    if (p.granularity !== "month" || !p.period) continue;
    let s = p.start.date;
    let d = compute(s);
    if (d && p.roll === "year" && d < ctx.today) {
      s = new Date(s.getFullYear() + 1, s.getMonth(), 1);
      d = compute(s);
    }
    if (!d) continue;
    const ordTxt = k === -1 ? "Last" : ordinal(k);
    out.push(dateVal(d, `${ordTxt} ${DAY_NAMES[wd]} of ${MONTH_NAMES[s.getMonth()]} ${s.getFullYear()}`, { conf: p.conf }));
  }
  return out;
}

function dayOrdinal(tok: string | undefined): number | undefined {
  if (tok === undefined) return undefined;
  const v = parseOrdinal(tok);
  return v !== undefined && v >= 1 && v <= 31 ? v : undefined;
}

/** "first week of january", "last week of december", "2nd week of next month": 7-day blocks of the month (days 1–7, 8–14, …; last = final 7 days). */
function parseWeekOfMonth(t: string[], ctx: Ctx): Val[] {
  const out: Val[] = [];
  if (t.length < 3 || t[1] !== "week" || (t[2] !== "of" && t[2] !== "in")) return out;
  const k = t[0] === "last" || t[0] === "final" ? -1 : parseOrdinal(t[0]!);
  if (k === undefined || k === 0 || k > 5) return out;
  const block = (s: Date): [Date, Date] | undefined => {
    const len = daysInMonth(s.getFullYear(), s.getMonth());
    const first = k === -1 ? len - 6 : 7 * (k - 1) + 1;
    if (first > len) return undefined;
    const last = Math.min(len, first + 6);
    return [new Date(s.getFullYear(), s.getMonth(), first), new Date(s.getFullYear(), s.getMonth(), last)];
  };
  for (const p of parsePeriod(t.slice(3), ctx, true)) {
    if (p.granularity !== "month" || !p.period) continue;
    let s = p.start.date;
    let b = block(s);
    if (b && p.roll === "year" && b[1] < ctx.today) {
      s = new Date(s.getFullYear() + 1, s.getMonth(), 1);
      b = block(s);
    }
    if (!b) continue;
    const ordTxt = k === -1 ? "Last" : ["First", "Second", "Third", "Fourth", "Fifth"][k - 1]!;
    out.push(
      rangeVal(dayM(b[0]), dayM(b[1]), "week", `${ordTxt} week of ${MONTH_NAMES[s.getMonth()]} ${s.getFullYear()} (${MONTH_NAMES[s.getMonth()]!.slice(0, 3)} ${b[0].getDate()}–${b[1].getDate()})`, {
        conf: p.conf,
        period: true,
      }),
    );
  }
  return out;
}

/** "the 15th", "15th of next month", "the 3rd of january", "next month on the 5th" */
function parseDayOfMonth(t: string[], ctx: Ctx): Val[] {
  const out: Val[] = [];
  // "next month on the 5th" / "january 5th"-style period first: rewrite to "5th of next month"
  const lastTok = t[t.length - 1];
  if (t.length >= 2 && dayOrdinal(lastTok) !== undefined && dayOrdinal(t[0]) === undefined) {
    const head = t[t.length - 2] === "on" ? t.slice(0, -2) : t.slice(0, -1);
    if (head.length && parsePeriod(head, ctx, true).some((p) => p.granularity === "month" && p.period && p.rel)) {
      return parseDayOfMonth([lastTok!, "of", ...head], ctx);
    }
  }
  const day = dayOrdinal(t[0]);
  if (day === undefined) return out;
  if (t.length === 1) {
    let s = new Date(ctx.today.getFullYear(), ctx.today.getMonth(), 1);
    for (let i = 0; i < 24; i++, s = addMonths(s, 1)) {
      if (day > daysInMonth(s.getFullYear(), s.getMonth())) continue;
      const d = new Date(s.getFullYear(), s.getMonth(), day);
      if (d < ctx.today) continue;
      out.push(dateVal(d, `The ${ordinal(day)} (${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()})`));
      break;
    }
    return out;
  }
  const m = t[1] === "of" || t[1] === "in" ? t.slice(2) : t.slice(1);
  for (const p of parsePeriod(m, ctx, true)) {
    if (p.granularity !== "month" || !p.period) continue;
    let s = p.start.date;
    let d = new Date(s.getFullYear(), s.getMonth(), day);
    if (p.roll === "year" && d < ctx.today) {
      s = new Date(s.getFullYear() + 1, s.getMonth(), 1);
      d = new Date(s.getFullYear(), s.getMonth(), day);
    }
    if (day > daysInMonth(s.getFullYear(), s.getMonth())) continue;
    out.push(dateVal(d, `${MONTH_NAMES[d.getMonth()]} ${day}, ${d.getFullYear()}`, { conf: p.conf, roll: p.roll }));
  }
  return out;
}

/** "next 3 days", "the past 2 weeks", "within the next 4 hours" */
function parseNextN(t: string[], ctx: Ctx): Val[] {
  const out: Val[] = [];
  let i = 0;
  if (["in", "within", "over", "during", "for"].includes(t[0] ?? "")) i = 1;
  const mod = t[i];
  let dir: 1 | -1;
  if (mod === "next" || mod === "coming" || mod === "following") dir = 1;
  else if (mod === "past" || mod === "last" || mod === "previous") dir = -1;
  else return out;
  for (const d of readDurations(t, i + 1, false)) {
    if (d.end !== t.length || d.parts.length !== 1) continue;
    const p = d.parts[0]!;
    if (p.n <= 0) continue;
    const txt = `${dir > 0 ? "Next" : "Past"} ${durText(d.parts)}`;
    if (SUB_DAY.has(p.unit)) {
      const nowM = timeM(ctx.now);
      const other = applyParts(nowM, d.parts, dir);
      const [s, e] = dir > 0 ? [nowM, other] : [other, nowM];
      out.push(rangeVal(s, e, p.unit === "hour" ? "hour" : "minute", txt));
      continue;
    }
    const today = dayM(ctx.today);
    let s: Moment;
    let e: Moment;
    if (p.unit === "bday") {
      const isB = (x: Date) => x.getDay() !== 0 && x.getDay() !== 6;
      if (dir > 0) {
        s = isB(ctx.today) ? today : dayM(addBusinessDays(ctx.today, 1));
        e = dayM(isB(ctx.today) ? addBusinessDays(ctx.today, p.n - 1) : addBusinessDays(ctx.today, p.n));
      } else {
        e = today;
        s = dayM(isB(ctx.today) ? addBusinessDays(ctx.today, -(p.n - 1)) : addBusinessDays(ctx.today, -p.n));
      }
    } else if (dir > 0) {
      s = today;
      e = dayM(addDays(applyParts(today, d.parts, 1).date, -1));
    } else {
      e = today;
      s = dayM(addDays(applyParts(today, d.parts, -1).date, 1));
    }
    out.push(rangeVal(s, e, "day", txt));
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// chrono-node bridge

/**
 * chrono's forwardDate compares a date-only result (implied 12:00) against the reference time, so after
 * noon "dec 8" typed on Dec 8 jumps a year (and a bare weekday a week). Undo that when the earlier
 * occurrence is still today or later.
 */
function unforward(d: Date, c: chrono.ParsedComponents, today: Date): Date {
  if (c.isCertain("hour") || c.isCertain("year")) return d;
  let prev: Date | undefined;
  if (c.isCertain("month")) prev = addMonths(d, -12);
  else if (c.isCertain("weekday") && !c.isCertain("day")) prev = addDays(d, -7);
  return prev && startOfDay(prev).getTime() >= today.getTime() ? prev : d;
}

function chronoToVal(r: chrono.ParsedResult, conf: number, today: Date): Val {
  const s = r.start;
  const hasTime = s.isCertain("hour");
  let sd = s.date();
  let edRaw = r.end?.date();
  if (r.end && edRaw && !s.isCertain("year") && !r.end.isCertain("year") && s.isCertain("month") && !hasTime) {
    // a whole range pushed a year ahead although it is still running ("dec 30 - jan 2" on Dec 31)
    const ps = addMonths(sd, -12);
    const pe = addMonths(edRaw, -12);
    if (startOfDay(pe).getTime() >= today.getTime() && ps.getTime() <= pe.getTime()) {
      sd = ps;
      edRaw = pe;
    }
  } else {
    sd = unforward(sd, s, today);
    if (r.end && edRaw) {
      const e2 = unforward(edRaw, r.end, today);
      if (e2.getTime() >= sd.getTime()) edRaw = e2;
    }
  }
  const start: Moment = hasTime ? timeM(sd) : dayM(sd);
  let roll: Val["roll"];
  if (!s.isCertain("year") && s.isCertain("month")) roll = "year";
  else if (!s.isCertain("month") && s.isCertain("weekday")) roll = "week";
  const base = {
    granularity: (hasTime ? timeGran(sd) : "day") as Granularity,
    description: fmtDateText(start),
    conf,
    roll,
    chrono: true,
  };
  if (r.end) {
    const eh = r.end.isCertain("hour") || hasTime;
    const ed = edRaw ?? r.end.date();
    const end: Moment = eh ? timeM(ed) : dayM(ed);
    return { kind: "range", start, end, ...base, description: `From ${fmtDateText(start)} to ${fmtDateText(end)}` };
  }
  return { kind: "date", start, ...base };
}

function chronoParse(text: string, now: Date): chrono.ParsedResult[] {
  try {
    return chrono.parse(text, now, { forwardDate: true });
  } catch {
    return [];
  }
}

function chronoFull(t: string[], ctx: Ctx): Val[] {
  const text = t.join(" ");
  return chronoParse(text, ctx.now)
    .filter((r) => r.index === 0 && r.text.length === text.length)
    .map((r) => chronoToVal(r, 0.85, ctx.today));
}

// ---------------------------------------------------------------------------------------------
// Grammar layers

function parseCore(t: string[], ctx: Ctx): Val[] {
  if (!t.length) return [];
  return memo(ctx, `C:${t.join(" ")}`, () => {
    if (t[0] === "on" && t.length > 1) return parseCore(t.slice(1), ctx);
    const out: Val[] = [
      ...parseAnchor(t, ctx),
      ...parseWeekday(t, ctx),
      ...parseOffset(t, ctx),
      ...parsePeriod(t, ctx, false),
      ...parseBoundary(t, ctx),
      ...parseOrdinalWeekday(t, ctx),
      ...parseWeekOfMonth(t, ctx),
      ...parseNextN(t, ctx),
      ...parseDayOfMonth(t, ctx),
    ];
    if (!out.length) out.push(...chronoFull(t, ctx));
    return out;
  });
}

function withClock(d: Val, tt: TimeTok): Val | undefined {
  if (d.kind !== "date" || d.start.hasTime) return undefined;
  const [h, m] = resolveSingle(tt);
  const dt = atTime(d.start.date, h, m);
  return {
    kind: "date",
    start: timeM(dt),
    granularity: timeGran(dt),
    description: `${d.description} ${tt.word && tt.word !== "noon" && tt.word !== "midnight" ? "" : "at "}${timeLabel(tt)}`.replace(
      /\s+/g,
      " ",
    ),
    conf: d.conf,
    roll: d.roll,
  };
}

function parseSingle(t: string[], ctx: Ctx): Val[] {
  if (!t.length) return [];
  return memo(ctx, `S:${t.join(" ")}`, () => {
    const n = t.length;
    const out: Val[] = [...parseCore(t, ctx)];
    for (const tt of parseTime(t, false)) {
      const v = withClock(dateVal(ctx.today, "Today"), tt);
      if (!v) continue;
      if (v.start.date.getTime() >= ctx.now.getTime()) {
        out.push({ ...v, timeOnly: true });
        continue;
      }
      // a bare clock time already past today means its next occurrence: the pm reading of an
      // ambiguous hour ("at 8" at 10:00 -> 20:00), otherwise the same time tomorrow
      let next: Val | undefined;
      const [h] = resolveSingle(tt);
      if (tt.ambiguous && !tt.word && h < 12) {
        const pm = atTime(ctx.today, h + 12, tt.m);
        if (pm.getTime() >= ctx.now.getTime()) next = withClock(dateVal(ctx.today, "Today"), { ...tt, h: h + 12, ambiguous: false });
      }
      next ??= withClock(dateVal(addDays(ctx.today, 1), "Tomorrow"), tt);
      if (next) out.push({ ...next, timeOnly: true });
      out.push({ ...v, conf: v.conf * 0.6, timeOnly: true });
    }
    if (n === 2 && t[0] === "this") {
      const w = own(TOD, t[1]);
      if (w) {
        const v = withClock(dateVal(ctx.today, "Today"), { h: w[0], m: w[1], ambiguous: false, bare: false, guess: false, word: w[2] });
        if (v) {
          const past = w[2] !== "midnight" && v.start.date.getTime() < ctx.now.getTime() && atTime(ctx.today, w[0] + 3, 0).getTime() <= ctx.now.getTime();
          out.push(past ? { ...v, description: `${v.description} (already past)`, conf: 0.7 } : v);
        }
      }
    }
    // "same time tomorrow", "this time next week": keep the current clock time
    if (n >= 3 && (t[0] === "same" || t[0] === "this") && t[1] === "time") {
      const rest = t.slice(2);
      const clock = (d: Date) => atTime(d, ctx.now.getHours(), ctx.now.getMinutes());
      const off = own(MOD_OFFSET, rest[0]);
      const pu = rest.length === 2 ? own(PERIOD_UNITS, rest[1]) : undefined;
      if (off !== undefined && off !== 0 && pu && pu !== "weekend") {
        const m = applyParts(timeM(clock(ctx.today)), [{ n: off, unit: pu }], 1);
        out.push({ kind: "date", start: m, granularity: timeGran(m.date), description: `This time ${lc(MOD_WORD[off]!)} ${pu}`, conf: 1 });
      } else {
        for (const v of parseSingle(rest, ctx)) {
          if (v.kind !== "date" || v.start.hasTime || v.timeOnly) continue;
          const dt = clock(v.start.date);
          out.push({ kind: "date", start: timeM(dt), granularity: timeGran(dt), description: `${v.description} at the same time (${fmtClock(dt.getHours(), dt.getMinutes())})`, conf: v.conf });
        }
      }
    }
    if (out.some((v) => !v.chrono) || n < 2) return out.filter((v) => !v.chrono || !out.some((o) => !o.chrono));
    return out;
  });
}

/** "tonight at 9" (21:00), "tonight at 12" / "midnight tonight" (the coming midnight), "tonight at 1am" (after midnight). */
function tonightAt(tt: TimeTok, ctx: Ctx): Val | undefined {
  if (tt.word && tt.word !== "midnight") return undefined;
  let h: number;
  if (tt.word === "midnight") h = 0;
  else if (tt.mer) h = to24(tt.h, tt.mer);
  else if (tt.ambiguous) h = tt.h === 12 ? 0 : tt.h + 12;
  else h = tt.h;
  // the night runs into the small hours of the next day
  const day = h < 6 ? addDays(ctx.today, 1) : ctx.today;
  const dt = atTime(day, h, tt.m);
  const label = tt.word === "midnight" || (h === 0 && tt.m === 0) ? "midnight" : fmtClock(h, tt.m);
  return { kind: "date", start: timeM(dt), granularity: timeGran(dt), description: `Tonight at ${label}`, conf: 1 };
}

/** parseSingle plus date+time splits. */
function parseDated(t: string[], ctx: Ctx): Val[] {
  if (!t.length) return [];
  return memo(ctx, `D:${t.join(" ")}`, () => {
    const n = t.length;
    const out: Val[] = [...parseSingle(t, ctx)];
    for (let k = 1; k < n; k++) {
      const a = t.slice(0, k);
      const b = t.slice(k);
      if (a.length === 1 && a[0] === "tonight") for (const tt of parseTime(b, false)) {
        const v = tonightAt(tt, ctx);
        if (v) out.push(v);
      }
      if (b.length === 1 && b[0] === "tonight") for (const tt of parseTime(a, false)) {
        const v = tonightAt(tt, ctx);
        if (v) out.push(v);
      }
      // date then time: "tomorrow at 5pm"
      const tb = parseTime(b, false);
      if (tb.length) {
        for (const d of parseSingle(a, ctx)) for (const tt of tb) {
          const v = d.timeOnly ? undefined : withClock(d, tt);
          if (v) out.push(v);
        }
      }
      // time then date: "5pm tomorrow", "noon on friday"
      const ta = parseTime(a, false);
      if (ta.length) {
        for (const d of parseSingle(b, ctx)) for (const tt of ta) {
          const v = d.timeOnly ? undefined : withClock(d, tt);
          if (v) out.push(v);
        }
      }
    }
    // a grammar reading exists: drop raw chrono duplicates of the same slice
    if (out.some((v) => !v.chrono)) return out.filter((v) => !v.chrono);
    return out;
  });
}

function rangeGran(a: Val, b: Val, s: Moment, e: Moment): Granularity {
  if (a.period && b.period && a.granularity === b.granularity) return a.granularity;
  if (s.hasTime || e.hasTime) {
    const g1 = s.hasTime ? timeGran(s.date) : "hour";
    const g2 = e.hasTime ? timeGran(e.date) : "hour";
    return g1 === "minute" || g2 === "minute" ? "minute" : "hour";
  }
  return "day";
}

/** Combine endpoints A and B into a range. Returns undefined for nonsense, including ranges ending before they start. */
function combine(a: Val, b: Val, ctx: Ctx): Val | undefined {
  // pure time ranges are handled by timeRange(); mixed time-only/dated endpoints are nonsense
  if (a.timeOnly || b.timeOnly) return undefined;
  // "this weekend to next weekend" where both name the same period: no range
  if (
    a.period &&
    b.period &&
    a.end &&
    b.end &&
    cmpMoments(a.start, b.start) === 0 &&
    cmpMoments(a.end, b.end) === 0
  ) {
    return undefined;
  }
  let start = a.start;
  let aDesc = a.description;
  let bs = b.start;
  let be = b.end ?? b.start;
  let bDesc = b.description;
  let conf = Math.min(a.conf, b.conf);
  if (cmpMoments(bs, start) < 0 && a.roll === "year" && b.roll === "year") {
    // both year-less ("dec 30 - jan 2" on Dec 31): A was pushed to next year although the range is still running
    const ps: Moment = { ...start, date: addMonths(start.date, -12) };
    if (cmpMoments(ps, bs) <= 0 && cmpMoments(be, dayM(ctx.today)) >= 0) {
      aDesc = reYear(a, ps, start.date.getFullYear());
      start = ps;
    }
  }
  if (cmpMoments(bs, start) < 0) {
    if (b.roll === "week") {
      while (cmpMoments(bs, start) < 0) {
        bs = { ...bs, date: addDays(bs.date, 7) };
        be = { ...be, date: addDays(be.date, 7) };
      }
      // the description named B's original date ("this coming Thursday"): name the rolled one instead
      bDesc = `${DAY_NAMES[bs.date.getDay()]}, ${fmtDateText(bs)}`;
    } else if (b.roll === "year") {
      const oldYear = bs.date.getFullYear();
      bs = { ...bs, date: addMonths(bs.date, 12) };
      be = { ...be, date: addMonths(be.date, 12) };
      bDesc = reYear(b, bs, oldYear);
    } else conf *= 0.5;
  }
  if (cmpMoments(be, start) < 0) return undefined;
  return rangeVal(start, be, rangeGran(a, b, start, be), `From ${lc(aDesc)} to ${lc(bDesc)}`, { conf });
}

function forRange(a: Val, parts: Part[], conf: number): Val | undefined {
  if (a.kind !== "date") return undefined;
  const sub = parts.some((p) => SUB_DAY.has(p.unit));
  const txt = `${a.description} for ${durText(parts)}`;
  if (a.start.hasTime) {
    const e = applyParts(a.start, parts, 1);
    return rangeVal(a.start, e, sub ? "minute" : "day", txt, { conf: a.conf * conf });
  }
  if (sub) {
    // "tomorrow for 2 hours": no start time to anchor the duration on, keep the (all-day) date itself
    return { ...a, description: `${a.description} (for ${durText(parts)}, no start time given)`, conf: a.conf * conf * 0.85 };
  }
  const endEx = applyParts(a.start, parts, 1);
  const e = dayM(addDays(endEx.date, -1));
  if (e.date < a.start.date) return undefined;
  return rangeVal(a.start, e, "day", txt, { conf: a.conf * conf });
}

function timeRange(left: string[], right: string[], ctx: Ctx): Val[] {
  const out: Val[] = [];
  for (let k = 0; k < left.length; k++) {
    let tl = left.slice(k);
    if (tl[0] === "from" || tl[0] === "between") tl = tl.slice(1);
    const dl = left.slice(0, k);
    while (dl.length && ["from", "between", "on"].includes(dl[dl.length - 1]!)) dl.pop();
    if (dl[0] === "from") dl.shift();
    const tA = parseTime(tl, true);
    if (!tA.length) continue;
    for (let m = 1; m <= right.length; m++) {
      const tB = parseTime(right.slice(0, m), true);
      if (!tB.length) continue;
      let dr = right.slice(m);
      if (dr[0] === "on") dr = dr.slice(1);
      if (dl.length && dr.length) continue;
      const dt = dl.length ? dl : dr;
      const dates: Val[] = dt.length
        ? parseSingle(dt, ctx).filter((v) => v.kind === "date" && !v.start.hasTime)
        : [dateVal(ctx.today, "Today")];
      for (const a of tA) {
        for (const b of tB) {
          const bothBare = a.bare && b.bare;
          let conf = bothBare ? (dt.length ? 0.85 : 0.6) : dt.length ? 0.95 : 0.8;
          if (a.word || b.word) conf *= 0.8;
          const [m1, m2] = resolvePair(a, b);
          const days = [...dates];
          if (!dt.length) {
            // a bare time range ("9-5") that is already over today means tomorrow's; today's stays an alternative
            let e0 = atTime(ctx.today, Math.floor(m2 / 60), m2 % 60);
            if (m2 <= m1) e0 = addDays(e0, 1);
            if (e0.getTime() <= ctx.now.getTime()) days.splice(0, 1, dateVal(addDays(ctx.today, 1), "Tomorrow"), dateVal(ctx.today, "Today", { conf: 0.6 }));
          }
          for (const d of days) {
            const s = atTime(d.start.date, Math.floor(m1 / 60), m1 % 60);
            let e = atTime(d.start.date, Math.floor(m2 / 60), m2 % 60);
            if (e <= s) e = atTime(addDays(d.start.date, 1), Math.floor(m2 / 60), m2 % 60);
            const g: Granularity = s.getMinutes() || e.getMinutes() ? "minute" : "hour";
            out.push(
              rangeVal(timeM(s), timeM(e), g, `${d.description}, ${fmtClock(s.getHours(), s.getMinutes())} to ${fmtClock(e.getHours(), e.getMinutes())}`, {
                conf: conf * d.conf,
              }),
            );
          }
        }
      }
    }
  }
  return out;
}

function parseRange(t: string[], ctx: Ctx): Val[] {
  if (t.length < 2) return [];
  return memo(ctx, `R:${t.join(" ")}`, () => {
    const n = t.length;
    const out: Val[] = [];
    for (let i = 1; i < n - 1; i++) {
      const c = t[i]!;
      if (!CONNECTORS.has(c)) continue;
      const left = t.slice(0, i);
      const right = t.slice(i + 1);
      const hasBetween = left.includes("between");
      if (c === "and" && !hasBetween) continue;
      out.push(...timeRange(left, right, ctx));
      let lcore = left;
      if (RANGE_OPENERS.has(lcore[0]!)) lcore = lcore.slice(1);
      if (!lcore.length || lcore.includes("between")) continue;
      // an endpoint may be a calendar period but not itself a range ("tomorrow to friday to monday")
      const endpoint = (v: Val) => v.kind === "date" || !!v.period;
      const As = parseDated(lcore, ctx).filter(endpoint).slice(0, 4);
      if (!As.length) continue;
      const Bs = parseDated(right, ctx).filter(endpoint).slice(0, 4);
      const plainFrom = out.length;
      for (const a of As) {
        let reanchor = false;
        for (const b of Bs) {
          const r = combine(a, b, ctx);
          if (r) out.push(r);
          else if (b.rel && cmpMoments(b.end ?? b.start, a.start) < 0) reanchor = true;
        }
        if (!reanchor) continue;
        // "from next month to the end of the year": a relative period/boundary B that lands before A
        // is read relative to A instead of now
        const actx: Ctx = { ...ctx, now: a.start.date, today: startOfDay(a.start.date), memo: new Map() };
        for (const b of parseDated(right, actx).slice(0, 4)) {
          if (!b.rel) continue;
          const r = combine(a, { ...b, description: b.description.replace(/\bthis\b/i, "that") }, ctx);
          if (r) out.push({ ...r, conf: r.conf * 0.9 });
        }
      }
      // "wednesday to friday next week": a qualifier trailing B also applies to a bare weekday A
      const wdA = lcore.length === 1 ? weekday(lcore[0]) : undefined;
      if (wdA !== undefined && right.length >= 2 && weekday(right[0]) !== undefined) {
        const plainTo = out.length;
        let anchored = false;
        for (const a of parseDated([lcore[0]!, ...right.slice(1)], ctx).filter((v) => v.kind === "date" && !v.chrono).slice(0, 2)) {
          for (const b of Bs) {
            if (b.chrono) continue;
            const r = combine({ ...a, roll: undefined }, b, ctx);
            if (r && cmpMoments(r.start, b.start) <= 0) {
              out.push(r);
              anchored = true;
            }
          }
        }
        if (anchored) for (let k = plainFrom; k < plainTo; k++) out[k] = { ...out[k]!, conf: out[k]!.conf * 0.6 };
      }
      // "dec 1 - 5": bare day number inherits A's month
      if (right.length === 1 && /^\d{1,2}(st|nd|rd|th)?$/.test(right[0]!)) {
        const day = parseInt(right[0]!, 10);
        for (const a of As) {
          if (a.kind !== "date" || a.start.hasTime || a.timeOnly) continue;
          const ad = a.start.date;
          if (day < 1 || day > daysInMonth(ad.getFullYear(), ad.getMonth())) continue;
          let e = new Date(ad.getFullYear(), ad.getMonth(), day);
          if (e < ad) e = addMonths(e, 1);
          out.push(rangeVal(a.start, dayM(e), "day", `From ${lc(a.description)} to the ${ordinal(day)}`, { conf: a.conf * 0.8 }));
        }
      }
    }

    // "A for N units" / "from A for N units"
    for (let i = 1; i < n - 1; i++) {
      if (t[i] !== "for") continue;
      let left = t.slice(0, i);
      if (RANGE_OPENERS.has(left[0]!)) left = left.slice(1);
      if (!left.length) continue;
      const durs = readDurations(t, i + 1, false).filter((d) => d.end === n);
      if (!durs.length) continue;
      for (const a of parseDated(left, ctx)) for (const d of durs) {
        const r = forRange(a, d.parts, 1);
        if (r) out.push(r);
      }
    }
    // "for N units starting A"
    if (t[0] === "for") {
      for (const d of readDurations(t, 1, false)) {
        let rest = t.slice(d.end);
        if (!["starting", "beginning", "from", "start", "since"].includes(rest[0] ?? "")) continue;
        rest = rest.slice(1);
        if (rest[0] === "on" || rest[0] === "from") rest = rest.slice(1);
        for (const a of parseDated(rest, ctx)) {
          const r = forRange(a, d.parts, 1);
          if (r) out.push(r);
        }
      }
    }
    // bare "for 2 hours" / "for a week": a duration starting now (sub-day) or today
    if (t[0] === "for") {
      for (const d of readDurations(t, 1, false)) {
        if (d.end !== n) continue;
        const sub = d.parts.some((p) => SUB_DAY.has(p.unit));
        const base: Val = sub
          ? { kind: "date", start: timeM(ctx.now), granularity: "minute", description: "Now", conf: 1 }
          : dateVal(ctx.today, "Today");
        const r = forRange(base, d.parts, 0.7);
        if (r) out.push(r);
      }
    }
    // "until friday" -> today .. friday, "until 5pm" -> now .. 17:00
    if (["until", "till", "til", "through", "thru"].includes(t[0]!)) {
      for (const b of parseDated(t.slice(1), ctx)) {
        const e = b.end ?? b.start;
        if (b.timeOnly && e.date.getTime() < ctx.now.getTime()) continue;
        if (cmpMoments(e, dayM(ctx.today)) < 0) continue;
        if (!e.hasTime && cmpMoments(e, dayM(ctx.today)) === 0) {
          // "until friday" on a Friday: just today, not a zero-length range
          out.push(dateVal(ctx.today, `Today (until ${lc(b.description).replace(/ \(today\)$/, "")})`, { conf: b.conf * 0.8 }));
          continue;
        }
        const s: Moment = e.hasTime ? timeM(ctx.now) : dayM(ctx.today);
        const from = e.hasTime ? "now" : "today";
        out.push(rangeVal(s, e, e.hasTime ? "minute" : "day", `From ${from} until ${lc(b.description)}`, { conf: b.conf * 0.8 }));
      }
    }
    return out;
  });
}

function parseExpr(t: string[], ctx: Ctx): Val[] {
  const out = [...parseDated(t, ctx), ...parseRange(t, ctx)];
  // when the grammar understood the phrase, raw chrono readings are only offered as top-level alternatives
  return out.some((v) => !v.chrono) ? out.filter((v) => !v.chrono) : out;
}

// ---------------------------------------------------------------------------------------------
// Public API

const WEAK_SINGLE = new Set(["may", "march", "mar", "sun", "sat", "mon", "wed", "second", "a", "an", "dec", "jan", "mo", "min"]);
const MAX_TOKENS = 24;
const RECURRENCE = new Set(["every", "each", "everyday", "daily", "weekly", "monthly", "yearly", "annually"]);
const MAX_RESULTS = 5;

interface Candidate {
  v: Val;
  matched: string;
  source: "grammar" | "chrono";
  conf: number;
}

function cleanInput(input: string): string {
  return input
    .trim()
    .replace(/^(?:when|what)(?:\s+is|'s|s)\s+/i, "")
    .replace(/[\s.,!?;:]+$/, "")
    .trim();
}

export function parseNaturalDate(input: string, options: ParseOptions = {}): ParseResult[] {
  const now = options.now ? new Date(options.now.getTime()) : new Date();
  const ctx: Ctx = {
    now,
    today: startOfDay(now),
    ws: options.weekStartsOn ?? 1,
    nextWeekday: options.nextWeekday ?? "upcoming",
    memo: new Map(),
  };
  const toks = stripPrefix(tokenize(input));
  if (!toks.length || toks.length > MAX_TOKENS) return [];
  // recurrences ("every friday", "each month", "everyday") are not single dates or ranges: answering with
  // the first occurrence would silently create a one-off event
  if (RECURRENCE.has(toks[0]!)) return [];
  const cleaned = cleanInput(input);
  const cands: Candidate[] = [];

  const full = parseExpr(toks, ctx);
  for (const v of full) {
    cands.push({ v, matched: cleaned, source: v.chrono ? "chrono" : "grammar", conf: v.conf * 0.95 });
  }

  if (!full.length && toks.length > 1) {
    // partial match: longest sub-slices that parse
    const n = toks.length;
    for (let len = n - 1; len >= 1; len--) {
      let found = false;
      for (let s = 0; s + len <= n; s++) {
        const slice = toks.slice(s, s + len);
        if (len === 1 && (WEAK_SINGLE.has(slice[0]!) || /^[\d.]+$/.test(slice[0]!) || parseOrdinal(slice[0]!) !== undefined)) continue;
        if (CONNECTORS.has(slice[0]!) || CONNECTORS.has(slice[len - 1]!)) continue;
        const vals = parseExpr(slice, ctx).filter((v) => !v.chrono && !v.wholeOnly);
        for (const v of vals) {
          cands.push({ v, matched: slice.join(" "), source: "grammar", conf: v.conf * (0.3 + 0.5 * (len / n)) });
          found = true;
        }
      }
      if (found) break;
    }
  }

  // chrono on the raw text: fallback, or alternative interpretation
  const hasGrammar = full.some((v) => !v.chrono);
  for (const r of chronoParse(cleaned, now)) {
    const coverage = r.text.length / Math.max(1, cleaned.length);
    // "2 weeks after christmas": chrono understood "2 weeks after" (from now) and ignored the anchor it
    // could not read. Counting from today instead of the anchor is wrong, so drop such readings.
    const rest = cleaned.slice(r.index + r.text.length).trim();
    if (rest && /\b(after|before|from|since|until|till|to)\s*$/i.test(r.text)) continue;
    // "for 2 hours" alone is a duration, not a date (chrono reads it as now + 2 hours)
    if (/^for\b/i.test(r.text.trim())) continue;
    // "2,5 hours" / "1.5 days": chrono kept only the digits after the separator
    if (/\d[.,]\s*$/.test(cleaned.slice(0, r.index))) continue;
    // "tonight at 12" / "midnight tonight": chrono applies tonight's pm to 12 and lands on noon
    if (/\b(tonight|midnight)\b/i.test(r.text) && r.start.get("hour") === 12) continue;
    const v = chronoToVal(r, 1, ctx.today);
    if (hasGrammar) {
      if (coverage < 0.75) continue;
      const inside = full.some(
        (g) =>
          g.kind === "range" &&
          g.end &&
          cmpMoments(v.start, g.start) >= 0 &&
          cmpMoments(v.start, g.end) <= 0,
      );
      if (inside) continue;
      const sameDayMoreSpecific = full.some(
        (g) => g.kind === "date" && v.kind === "date" && !v.start.hasTime && cmpMoments(g.start, v.start) === 0,
      );
      if (sameDayMoreSpecific) continue;
      cands.push({ v, matched: r.text, source: "chrono", conf: 0.5 * coverage });
    } else {
      if (coverage < 0.25) continue;
      cands.push({ v, matched: r.text, source: "chrono", conf: 0.85 * coverage });
    }
  }

  cands.sort((a, b) => b.conf - a.conf);
  const seen = new Set<string>();
  const results: ParseResult[] = [];
  for (const c of cands) {
    const v = c.v;
    // never surface unusable dates ("in 1000000 years") or ranges that end before they start
    if (!validDate(v.start.date) || (v.end && !validDate(v.end.date))) continue;
    if (v.kind === "range" && v.end && cmpMoments(v.end, v.start) < 0) continue;
    const key = [
      v.kind,
      v.start.date.getTime(),
      v.start.hasTime,
      v.kind === "range" ? v.end?.date.getTime() : "",
      v.kind === "range" ? v.end?.hasTime : "",
    ].join("|");
    if (seen.has(key)) continue;
    seen.add(key);
    const res: ParseResult = {
      kind: v.kind,
      start: { date: new Date(v.start.date.getTime()), hasTime: v.start.hasTime },
      granularity: v.granularity,
      matchedText: c.matched,
      description: v.description,
      source: c.source,
      confidence: Math.round(Math.max(0, Math.min(1, c.conf)) * 100) / 100,
    };
    if (v.kind === "range" && v.end) res.end = { date: new Date(v.end.date.getTime()), hasTime: v.end.hasTime };
    results.push(res);
    if (results.length >= MAX_RESULTS) break;
  }
  return results;
}
