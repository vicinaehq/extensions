import os from "node:os";
import path from "node:path";
import { showHUD, showInFileBrowser, showToast, Toast } from "@vicinae/api";
import { openExternal, openUrl } from "./openExternal";
import type { ParseResult } from "../lib/parser";
import {
  type CalendarEvent,
  eventFromResult,
  googleCalendarUrl,
  outlookCalendarUrl,
  writeIcsFile,
} from "../lib/calendar";
import { formatResultTitle } from "../lib/format";
import { EVENT_TARGETS, type EventTarget } from "../lib/preferences";

export const DEFAULT_EVENT_TITLE = "New event";

export function targetTitle(target: EventTarget): string {
  return EVENT_TARGETS.find((t) => t.value === target)?.title ?? target;
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/** Stable key used to compare/dedupe interpretations. */
export function resultKey(r: ParseResult): string {
  const m = (x?: { date: Date; hasTime: boolean }) => (x ? `${x.date.getTime()}:${x.hasTime ? 1 : 0}` : "-");
  return `${r.kind}|${m(r.start)}|${m(r.end)}`;
}

/** Whether a result naturally maps to an all-day event. */
export function isAllDayResult(r: ParseResult): boolean {
  return !r.start.hasTime && !(r.end?.hasTime ?? false);
}

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes(), d.getSeconds());
}

const DEFAULT_START_HOUR = 9;

export interface BuildEventOptions {
  title: string;
  defaultDurationMinutes: number;
  allDay?: boolean; // override; undefined = derive from parse
  location?: string;
  description?: string;
}

/**
 * Builds the calendar event for a result, honoring an explicit all-day override from the form.
 */
export function buildEvent(r: ParseResult, opts: BuildEventOptions): CalendarEvent {
  const location = opts.location?.trim() || undefined;
  const description = opts.description?.trim() || undefined;
  const title = opts.title.trim() || DEFAULT_EVENT_TITLE;
  const ev = eventFromResult(r, {
    title,
    defaultDurationMinutes: opts.defaultDurationMinutes,
    location,
    description,
  });
  if (opts.allDay === undefined || opts.allDay === ev.allDay) return ev;

  const lastDay = r.end ? r.end.date : r.start.date;
  if (opts.allDay) {
    // Timed -> all-day: cover every touched day (exclusive end = midnight after last day).
    const start = startOfDay(r.start.date);
    let end = addDays(startOfDay(lastDay), 1);
    if (end <= start) end = addDays(start, 1);
    return { ...ev, allDay: true, start, end };
  }

  // All-day -> timed: use clock time when present, otherwise default to 09:00.
  const withDefaultTime = (m: { date: Date; hasTime: boolean }) =>
    m.hasTime ? new Date(m.date) : new Date(m.date.getFullYear(), m.date.getMonth(), m.date.getDate(), DEFAULT_START_HOUR);
  const start = withDefaultTime(r.start);
  const durationMs = opts.defaultDurationMinutes * 60_000;
  let end: Date;
  if (r.end) {
    end = r.end.hasTime ? new Date(r.end.date) : new Date(withDefaultTime(r.end).getTime() + durationMs);
  } else {
    end = new Date(start.getTime() + durationMs);
  }
  if (end <= start) end = new Date(start.getTime() + durationMs);
  return { ...ev, allDay: false, start, end };
}

export function downloadsDir(): string {
  return path.join(os.homedir(), "Downloads");
}

/** Performs the target action (open .ics / web calendar). Throws on failure. */
export async function sendEventToTarget(ev: CalendarEvent, target: EventTarget): Promise<void> {
  switch (target) {
    case "ics": {
      const file = await writeIcsFile(ev);
      await openExternal(file);
      return;
    }
    case "google":
      await openUrl(googleCalendarUrl(ev));
      return;
    case "outlook":
      await openUrl(outlookCalendarUrl(ev));
      return;
  }
}

/**
 * Sends the event to the target and shows a success/failure toast. Returns success.
 * With `closeWithHud`, success closes the launcher window and confirms with a HUD instead (a toast
 * would vanish with the window).
 */
export async function addEventWithToast(
  ev: CalendarEvent,
  target: EventTarget,
  r: ParseResult,
  options: { closeWithHud?: boolean } = {},
): Promise<boolean> {
  const toast = await showToast({ style: Toast.Style.Animated, title: "Creating event…" });
  try {
    await sendEventToTarget(ev, target);
    if (options.closeWithHud) {
      await toast.hide();
      await showHUD(`Event sent to ${targetTitle(target)}: ${ev.title} · ${formatResultTitle(r)}`, { clearRootSearch: true });
      return true;
    }
    toast.style = Toast.Style.Success;
    toast.title = `Event sent to ${targetTitle(target)}`;
    toast.message = `${ev.title} · ${formatResultTitle(r)}`;
    return true;
  } catch (error) {
    toast.style = Toast.Style.Failure;
    toast.title = "Could not create event";
    toast.message = errorMessage(error);
    return false;
  }
}

/** Saves the .ics to ~/Downloads, reveals it, and toasts. */
export async function saveIcsToDownloads(ev: CalendarEvent): Promise<void> {
  try {
    const file = await writeIcsFile(ev, downloadsDir());
    await showToast({ style: Toast.Style.Success, title: "Saved .ics file", message: file });
    try {
      await showInFileBrowser(file, { select: true });
    } catch {
      // Revealing the file is best-effort.
    }
  } catch (error) {
    await showToast({ style: Toast.Style.Failure, title: "Could not save .ics file", message: errorMessage(error) });
  }
}
