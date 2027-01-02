import type { WindowInfo } from "./types";

export type WindowsResult = WindowInfo[] | { windows: WindowInfo[] };

/** Normalize `windows` responses (array or `{ windows }`) into a list. Pure. */
export function windowsOf(result: WindowsResult | undefined | null): WindowInfo[] {
  if (!result) return [];
  return Array.isArray(result) ? result : (result.windows ?? []);
}

/** The focused window, or the first window when none is focused. Pure. */
export function pickWindow(windows: WindowInfo[]): WindowInfo | undefined {
  return windows.find((w) => w.focused) ?? windows[0];
}
