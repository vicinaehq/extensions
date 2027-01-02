import type { WindowInfo } from "./types";

type Common = { id: string; closedAt: number; profile: string };

export type ClosedItem = Common &
  (
    | { kind: "tab"; url: string; title: string; group: string | null }
    | { kind: "group"; name: string; tabs: number }
    | { kind: "window"; tabs: number; groups?: number }
  );

/** `window` is the open window whose History menu lists the item, and where it is reopened. */
export type ClosedEntry = { item: ClosedItem; window?: string };

export type ClosedWindow = Pick<WindowInfo, "id" | "focused" | "profile">;

/**
 * One window id per profile that has an open window, focused windows first, so
 * `closed.list` can be queried once per profile. Falls back to one call without a window.
 */
export function closedTargets(windows: ClosedWindow[]): (string | undefined)[] {
  const byProfile = new Map<string, string>();
  const ordered = [...windows.filter((x) => x.focused), ...windows.filter((x) => !x.focused)];
  for (const win of ordered) {
    const profile = win.profile ?? "";
    if (profile && !byProfile.has(profile)) byProfile.set(profile, win.id);
  }
  return byProfile.size > 0 ? [...byProfile.values()] : [undefined];
}

/** Flatten per-window `closed.list` answers, de-duplicate by id and sort newest first. Pure. */
export function mergeClosedLists(lists: { window?: string; items: ClosedItem[] }[]): ClosedEntry[] {
  const seen = new Set<string>();
  const out: ClosedEntry[] = [];
  for (const list of lists) {
    for (const item of list.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push({ item, window: list.window });
    }
  }
  return out.sort((a, b) => b.item.closedAt - a.item.closedAt);
}
