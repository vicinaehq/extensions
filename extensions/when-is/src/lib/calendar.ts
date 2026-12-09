import { randomUUID } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { access, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ParseResult } from "./parser";

export interface CalendarEvent {
  title: string;
  start: Date;
  end: Date; // exclusive end. All-day: midnight of the day AFTER the last day.
  allDay: boolean;
  location?: string;
  description?: string;
}

export const DEFAULT_PRODID = "-//when-is//Vicinae//EN";

/* ------------------------------------------------------------------ */
/* Date helpers                                                         */
/* ------------------------------------------------------------------ */

const pad = (n: number, width = 2): string => String(n).padStart(width, "0");

/** Local midnight of `d`. */
function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Local midnight `n` calendar days after `d` (DST-safe). */
function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
}

/** `d` with seconds and milliseconds dropped. */
function floorMinute(d: Date): Date {
  const out = new Date(d.getTime());
  out.setSeconds(0, 0);
  return out;
}

/** YYYYMMDD from local date components. */
function basicDate(d: Date): string {
  return `${pad(d.getFullYear(), 4)}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
}

/** YYYYMMDDTHHMMSSZ in UTC. */
function basicUtc(d: Date): string {
  return (
    `${pad(d.getUTCFullYear(), 4)}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}` +
    `T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`
  );
}

/** YYYY-MM-DD from local date components. */
function isoDate(d: Date): string {
  return `${pad(d.getFullYear(), 4)}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** YYYY-MM-DDTHH:MM:SSZ (UTC, no milliseconds). */
function isoUtc(d: Date): string {
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

/* ------------------------------------------------------------------ */
/* Event derivation                                                     */
/* ------------------------------------------------------------------ */

/**
 * Turn a parse result into a calendar event.
 *
 * - date without time  → all-day event covering that single day.
 * - date with time     → timed event of `defaultDurationMinutes`.
 * - range, no times    → all-day event covering every day start..end inclusive.
 * - range, both times  → timed event start..end (if end == start, falls back to start + default duration).
 * - a reversed range (end before start) is treated as the same span in forward order, matching
 *   format.ts formatDuration; timed starts/ends are truncated to whole minutes.
 * - range, only START has a time ("tomorrow at 3pm until friday") → timed event from the start time
 *   until the END of the end day (midnight after it). The date-only side keeps its "whole day"
 *   meaning, consistent with inclusive all-day ranges, so nothing on the last day is cut off.
 * - range, only END has a time ("from monday until wednesday at noon") → timed event from the
 *   START of the start day (00:00) until the end time, by the same reasoning.
 */
export function eventFromResult(
  r: ParseResult,
  opts: { title: string; defaultDurationMinutes: number; location?: string; description?: string },
): CalendarEvent {
  const base = {
    title: opts.title,
    ...(opts.location ? { location: opts.location } : {}),
    ...(opts.description ? { description: opts.description } : {}),
  };
  const durationMs = Math.max(1, opts.defaultDurationMinutes) * 60_000;
  let { start } = r;
  let end = r.kind === "range" ? r.end : undefined;
  // A reversed range ("end" before "start") covers the same span in forward order; format.ts's
  // formatDuration applies the same normalization so the preview matches the created event.
  if (end) {
    const reversed =
      start.hasTime && end.hasTime
        ? end.date.getTime() < start.date.getTime()
        : startOfDay(end.date).getTime() < startOfDay(start.date).getTime();
    if (reversed) [start, end] = [end, start];
  }
  // Timed events start/end on whole minutes ("in 2 hours" computed at 10:00:12 -> 12:00, not 12:00:12).
  if (start.hasTime) start = { ...start, date: floorMinute(start.date) };
  if (end?.hasTime) end = { ...end, date: floorMinute(end.date) };

  if (!end) {
    if (!start.hasTime) {
      const s = startOfDay(start.date);
      return { ...base, start: s, end: addDays(s, 1), allDay: true };
    }
    return { ...base, start: new Date(start.date), end: new Date(start.date.getTime() + durationMs), allDay: false };
  }

  if (!start.hasTime && !end.hasTime) {
    const s = startOfDay(start.date);
    let e = addDays(end.date, 1);
    if (e.getTime() <= s.getTime()) e = addDays(s, 1);
    return { ...base, start: s, end: e, allDay: true };
  }

  const s = start.hasTime ? new Date(start.date) : startOfDay(start.date);
  let e = end.hasTime ? new Date(end.date) : addDays(end.date, 1);
  if (e.getTime() <= s.getTime()) e = new Date(s.getTime() + durationMs);
  return { ...base, start: s, end: e, allDay: false };
}

/* ------------------------------------------------------------------ */
/* ICS (RFC 5545)                                                       */
/* ------------------------------------------------------------------ */

/** Escape a TEXT value (RFC 5545 §3.3.11). */
export function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n")
    // TEXT excludes CONTROL characters other than HTAB (RFC 5545 §3.3.11, TSAFE-CHAR)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
}

const encoder = new TextEncoder();

/**
 * Fold a content line to at most 75 octets per physical line (RFC 5545 §3.1).
 * Never splits a multi-byte UTF-8 sequence (iterates by code point). Continuation lines start with a
 * single space, which counts toward their 75 octets. Lines are joined with CRLF.
 */
export function foldLine(line: string): string {
  const out: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const ch of line) {
    const bytes = encoder.encode(ch).length;
    if (currentBytes + bytes > 75) {
      out.push(current);
      current = " ";
      currentBytes = 1;
    }
    current += ch;
    currentBytes += bytes;
  }
  out.push(current);
  return out.join("\r\n");
}

export function buildICS(ev: CalendarEvent, opts?: { uid?: string; now?: Date; prodId?: string }): string {
  const uid = opts?.uid ?? `${randomUUID()}@when-is`;
  const now = opts?.now ?? new Date();
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${opts?.prodId ?? DEFAULT_PRODID}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${basicUtc(now)}`,
  ];
  if (ev.allDay) {
    const s = startOfDay(ev.start);
    let e = startOfDay(ev.end);
    if (e.getTime() <= s.getTime()) e = addDays(s, 1);
    lines.push(`DTSTART;VALUE=DATE:${basicDate(s)}`, `DTEND;VALUE=DATE:${basicDate(e)}`, "TRANSP:TRANSPARENT");
  } else {
    lines.push(`DTSTART:${basicUtc(ev.start)}`, `DTEND:${basicUtc(ev.end)}`);
  }
  lines.push(`SUMMARY:${escapeText(ev.title)}`);
  if (ev.location) lines.push(`LOCATION:${escapeText(ev.location)}`);
  if (ev.description) lines.push(`DESCRIPTION:${escapeText(ev.description)}`);
  lines.push("END:VEVENT", "END:VCALENDAR");
  return lines.map(foldLine).join("\r\n") + "\r\n";
}

/* ------------------------------------------------------------------ */
/* Web calendar URLs                                                    */
/* ------------------------------------------------------------------ */

function query(params: [string, string | undefined][]): string {
  return params
    .filter((p): p is [string, string] => p[1] !== undefined && p[1] !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
}

/**
 * Google Calendar "create event" template URL.
 * dates=YYYYMMDD/YYYYMMDD (exclusive end) for all-day, YYYYMMDDTHHMMSSZ/… (UTC) for timed.
 */
export function googleCalendarUrl(ev: CalendarEvent): string {
  const dates = ev.allDay
    ? `${basicDate(ev.start)}/${basicDate(ev.end)}`
    : `${basicUtc(ev.start)}/${basicUtc(ev.end)}`;
  return (
    "https://calendar.google.com/calendar/render?" +
    query([
      ["action", "TEMPLATE"],
      ["text", ev.title],
      ["dates", dates],
      ["details", ev.description],
      ["location", ev.location],
    ])
  );
}

/**
 * Outlook.com compose deeplink. All-day: startdt/enddt are YYYY-MM-DD (exclusive end) with allday=true;
 * timed: UTC ISO 8601 "YYYY-MM-DDTHH:MM:SSZ" with allday=false.
 */
export function outlookCalendarUrl(ev: CalendarEvent): string {
  const startdt = ev.allDay ? isoDate(ev.start) : isoUtc(ev.start);
  const enddt = ev.allDay ? isoDate(ev.end) : isoUtc(ev.end);
  return (
    "https://outlook.live.com/calendar/0/deeplink/compose?path=/calendar/action/compose&rru=addevent&" +
    query([
      ["subject", ev.title],
      ["startdt", startdt],
      ["enddt", enddt],
      ["allday", ev.allDay ? "true" : "false"],
      ["body", ev.description],
      ["location", ev.location],
    ])
  );
}

/* ------------------------------------------------------------------ */
/* File output                                                          */
/* ------------------------------------------------------------------ */

export function slugify(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50)
    .replace(/-+$/g, "");
  return slug || "event";
}

/**
 * Per-user private directory for generated .ics files: `$XDG_RUNTIME_DIR/when-is` (mode 0700) when
 * available, otherwise a fresh `mkdtemp` directory under `os.tmpdir()` (never a shared, predictable
 * `/tmp/when-is` that another local user could own or read).
 */
async function privateIcsDir(): Promise<string> {
  const runtime = process.env.XDG_RUNTIME_DIR;
  if (runtime) {
    const dir = join(runtime, "when-is");
    try {
      await mkdir(dir, { recursive: true, mode: 0o700 });
      await access(dir, fsConstants.W_OK);
      return dir;
    } catch {
      // fall through to a private temp directory
    }
  }
  return mkdtemp(join(tmpdir(), "when-is-"));
}

/**
 * Write the event as an .ics file and return its path. Without `dir`, the file goes to a per-user
 * private directory (see privateIcsDir) and is created with mode 0600.
 */
export async function writeIcsFile(ev: CalendarEvent, dir?: string): Promise<string> {
  const name = `${slugify(ev.title)}-${Date.now()}.ics`;
  const content = buildICS(ev);
  if (dir !== undefined) {
    await mkdir(dir, { recursive: true });
    const path = join(dir, name);
    await writeFile(path, content, "utf8");
    return path;
  }
  let target = await privateIcsDir();
  try {
    const path = join(target, name);
    await writeFile(path, content, { encoding: "utf8", mode: 0o600 });
    return path;
  } catch {
    target = await mkdtemp(join(tmpdir(), "when-is-"));
    const path = join(target, name);
    await writeFile(path, content, { encoding: "utf8", mode: 0o600 });
    return path;
  }
}
