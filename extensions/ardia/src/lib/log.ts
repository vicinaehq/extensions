import { getPreferenceValues } from "@vicinae/api";
import { formatDebugLine } from "./log-format";
import type { Preferences } from "./types";

let cachedEnabled: boolean | undefined;

/** Whether the Debug Logging preference is enabled. Cached per extension worker. */
export function debugEnabled(): boolean {
  if (cachedEnabled !== undefined) return cachedEnabled;
  try {
    cachedEnabled = Boolean(getPreferenceValues<Preferences>().debugLogging);
  } catch {
    cachedEnabled = false;
  }
  return cachedEnabled;
}

/**
 * Write a single diagnostic line to stderr when Debug Logging is enabled.
 * Vicinae captures extension stderr under
 * `~/.local/share/vicinae/support/ardia/.vicinae/stderr.txt`.
 * Logging must never break a command.
 */
export function debugLog(scope: string, event: string, fields?: Record<string, unknown>): void {
  if (!debugEnabled()) return;
  try {
    console.error(formatDebugLine(scope, event, fields));
  } catch {
    // ignore logging failures
  }
}
