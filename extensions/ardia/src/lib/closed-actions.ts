import { call } from "./ardia";
import { closedTargets, mergeClosedLists, type ClosedEntry, type ClosedItem } from "./closed";
import { focusArdia, focusArdiaWindow } from "./open";
import type { WindowInfo } from "./types";
import { windowsOf, type WindowsResult } from "./windows";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Recently closed tabs, groups and windows, newest first, across profiles with open windows. */
export async function closedEntries(): Promise<ClosedEntry[]> {
  const windows = windowsOf(await call<WindowsResult>("windows"));
  const targets = closedTargets(windows);
  const lists = await Promise.all(
    targets.map(async (window) => ({
      window,
      items: await call<ClosedItem[]>("closed.list", window ? { window } : {}),
    })),
  );
  return mergeClosedLists(lists);
}

/**
 * Reopen a closed tab, group or window, then raise the right Ardia window.
 * For a closed window the newly created window id is found by diffing `windows`.
 */
export async function restoreClosedEntry(entry: ClosedEntry): Promise<boolean> {
  let before = new Set<string>();
  if (entry.item.kind === "window") {
    const windows = await call<WindowsResult>("windows").catch(() => [] as WindowInfo[]);
    before = new Set(windowsOf(windows).map((w) => w.id));
  }

  await call("closed.restore", {
    id: entry.item.id,
    ...(entry.window ? { window: entry.window } : {}),
  });

  if (entry.item.kind === "window") {
    for (let attempt = 0; attempt < 10; attempt++) {
      const windows = await call<WindowsResult>("windows").catch(() => [] as WindowInfo[]);
      const fresh = windowsOf(windows).find((w) => !before.has(w.id));
      if (fresh) return focusArdiaWindow(fresh.id);
      await wait(120);
    }
    return focusArdia();
  }

  return entry.window ? focusArdiaWindow(entry.window) : focusArdia();
}
