import { WindowManagement } from "@vicinae/api";
import { ardia, call } from "./ardia";
import { detectDesktop } from "./desktop";
import { debugLog } from "./log";
import { redactMessage } from "./log-format";
import type { Tab, WindowInfo } from "./types";
import { matchTitle } from "./window-title";
import { pickWindow, windowsOf, type WindowsResult } from "./windows";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const norm = (value: string | null | undefined) => (value ?? "").trim().toLowerCase();
const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function isArdiaWindow(window: WindowManagement.Window): boolean {
  const app = window.application;
  if (!app) return false;
  const id = (app.id ?? "").toLowerCase();
  const name = (app.name ?? "").toLowerCase();
  return id === "ardia.desktop" || id === "ardia" || name === "ardia";
}

/**
 * Title candidates for an Ardia window's active tab (what the compositor window title should
 * be). Includes the raw title plus URL/host so a freshly loaded page matches even before its
 * final title arrives.
 */
async function activeTabTitleCandidates(windowId: string): Promise<string[]> {
  const tabs = await call<Tab[]>("tabs.list", { window: windowId }).catch(() => [] as Tab[]);
  const active = tabs.find((t) => t.window === windowId && t.active);
  if (!active) return [];
  const out = new Set<string>();
  const title = active.customTitle?.trim() || active.title?.trim();
  if (title) out.add(norm(title));
  if (active.url) {
    out.add(norm(active.url));
    try {
      const u = new URL(active.url);
      out.add(norm(u.host));
      out.add(norm(u.hostname));
    } catch {
      // ignore invalid URL
    }
  }
  return [...out].filter(Boolean);
}

/**
 * Raise an Ardia window using Vicinae's window-management integration.
 *
 * On GNOME/Wayland this is the only reliable way to bring Ardia to the front from a
 * background command: raw CLI `windows.focus` / `tabs.focus` are blocked by the
 * compositor's focus-stealing prevention while another app is active. Vicinae talks to
 * its GNOME Shell extension (gnome-window-manager.cpp → focusWindowSync).
 *
 * If `ardiaWindowId` is known and several Ardia windows are open, the compositor window is
 * matched by the title of that Ardia window's active tab (title/URL/host, tolerant of WM
 * decorations like "Title — Ardia"). Window titles can lag behind a navigation/new tab, so
 * matching is retried briefly (up to ~1 s). Only then fall back to the active/first Ardia
 * window.
 */
export async function focusArdiaWindow(ardiaWindowId?: string): Promise<boolean> {
  const started = Date.now();
  try {
    let ardiaWindows = (await WindowManagement.getWindows()).filter(isArdiaWindow);
    debugLog("focus", "candidates", {
      desktop: detectDesktop(),
      count: ardiaWindows.length,
    });
    if (ardiaWindows.length === 0) {
      debugLog("focus", "failed", { reason: "no-ardia-window", ms: Date.now() - started });
      return false;
    }

    let target: WindowManagement.Window | undefined;
    let matchedByTitle = false;
    let attempts = 0;

    if (ardiaWindowId) {
      if (ardiaWindows.length === 1) {
        target = ardiaWindows[0];
        attempts = 1;
      } else {
        for (let attempt = 0; attempt < 9 && !target; attempt++) {
          attempts = attempt + 1;
          if (attempt > 0) {
            await wait(120);
            ardiaWindows = (await WindowManagement.getWindows()).filter(isArdiaWindow);
            if (ardiaWindows.length === 0) {
              debugLog("focus", "failed", { reason: "no-ardia-window", ms: Date.now() - started });
              return false;
            }
            if (ardiaWindows.length === 1) {
              target = ardiaWindows[0];
              break;
            }
          }
          target = matchTitle(ardiaWindows, await activeTabTitleCandidates(ardiaWindowId));
          if (target) matchedByTitle = true;
        }
      }
    }

    target ??= ardiaWindows.find((w) => w.active) ?? ardiaWindows[0];
    if (!target) {
      debugLog("focus", "failed", { reason: "no-target", ms: Date.now() - started });
      return false;
    }
    const raised = Boolean(await target.focus());
    debugLog("focus", "result", {
      raised,
      matchedByTitle,
      attempts,
      ms: Date.now() - started,
    });
    return raised;
  } catch (e) {
    debugLog("focus", "error", {
      desktop: detectDesktop(),
      message: redactMessage(errorText(e)),
      ms: Date.now() - started,
    });
    return false;
  }
}

/** Extract the window id returned by `windows.create` (string, or {window}/{id} object). */
function createdWindowId(result: unknown): string | undefined {
  if (typeof result === "string") return result.trim() || undefined;
  if (result && typeof result === "object") {
    const obj = result as { window?: unknown; id?: unknown };
    if (typeof obj.window === "string" && obj.window.trim()) return obj.window;
    if (typeof obj.id === "string" && obj.id.trim()) return obj.id;
  }
  return undefined;
}

/** Focus an Ardia window (Windows command): raise via WindowManagement, CLI best-effort. */
export async function focusArdiaWindowById(windowId: string): Promise<boolean> {
  const raised = await focusArdiaWindow(windowId);
  await call("windows.focus", { window: windowId }).catch((e) =>
    debugLog("focus", "cli-focus-error", { message: redactMessage(errorText(e)) }),
  );
  return raised;
}

/**
 * Create a new Ardia window (`windows.create`) and raise it through WindowManagement so it
 * appears in front even when another app is active. Options: profile, container, url, layout.
 */
export async function openWindow(options: Record<string, unknown> = {}): Promise<boolean> {
  const created = await call<unknown>("windows.create", options);
  const windowId = createdWindowId(created);
  debugLog("openWindow", "created", { hasWindowId: Boolean(windowId) });
  if (!windowId) return focusArdia();
  return focusArdiaWindow(windowId);
}

/** Bring an Ardia window to the front and make it key (optimistic CLI fallback). */
export async function focusWindow(windowId: string): Promise<void> {
  await call("windows.focus", { window: windowId });
}

/** Raise Ardia: Vicinae window management first, CLI fallback best-effort. */
export async function focusArdia(): Promise<boolean> {
  if (await focusArdiaWindow()) return true;
  try {
    const windows = windowsOf(await call<WindowsResult>("windows"));
    const target = pickWindow(windows);
    debugLog("focus", "cli-fallback", { hasTarget: Boolean(target) });
    if (target) await focusWindow(target.id);
  } catch (e) {
    debugLog("focus", "cli-fallback-error", { message: redactMessage(errorText(e)) });
  }
  return false;
}

/**
 * Activate a tab and raise its window.
 *
 * 1. `tabs.focus {tab}` — activates + raises + confirms native focus; works when Ardia is
 *    already frontmost / the compositor allows it.
 * 2. On failure (background window, Wayland focus policy): raise the window through
 *    Vicinae's WindowManagement integration, then retry `tabs.focus`.
 * 3. Still failing: `ardia tabs activate <id>` ensures the tab is shown; returns raised=false so
 *    the caller can show a "switch to Ardia" HUD.
 */
export async function activateTab(tabId: string, windowId?: string): Promise<boolean> {
  try {
    await call("tabs.focus", { tab: tabId });
    debugLog("activateTab", "result", { raised: true, path: "tabs.focus" });
    return true;
  } catch (e) {
    debugLog("activateTab", "tabs-focus-failed", { message: redactMessage(errorText(e)) });
  }

  const raised = windowId ? await focusArdiaWindow(windowId) : await focusArdia();
  if (raised) {
    try {
      await call("tabs.focus", { tab: tabId });
      debugLog("activateTab", "result", {
        raised: true,
        path: "window-management+tabs.focus",
      });
      return true;
    } catch (e) {
      debugLog("activateTab", "tabs-focus-retry-failed", {
        message: redactMessage(errorText(e)),
      });
    }
  }

  await ardia(["tabs", "activate", tabId]);
  if (!raised && windowId) {
    await call("windows.focus", { window: windowId }).catch((e) =>
      debugLog("activateTab", "cli-window-focus-failed", {
        message: redactMessage(errorText(e)),
      }),
    );
  }
  debugLog("activateTab", "result", { raised, path: "cli-activate" });
  return raised;
}

/**
 * Open a URL the way an external app would (`open_url` honours Air Traffic routing and the
 * last-used profile), then activate the resulting tab / raise its window.
 *
 * `open_url` only returns {opened}, so the new tab is found by diffing `tabs.list`.
 */
export async function openInArdia(url: string): Promise<boolean> {
  const started = Date.now();
  const before = await call<Tab[]>("tabs.list").catch(() => [] as Tab[]);
  const known = new Set(before.map((t) => t.id));

  const res = await call<{ opened?: unknown }>("open_url", { url });
  if (res && res.opened === false) {
    throw new Error("Ardia did not open the URL (an Air Traffic rule may have dropped it).");
  }

  let target: Tab | undefined;
  let attempts = 0;
  for (let attempt = 0; attempt < 10 && !target; attempt++) {
    attempts = attempt + 1;
    const after = await call<Tab[]>("tabs.list").catch(() => [] as Tab[]);
    const fresh = after.filter((t) => !known.has(t.id));
    target = fresh.find((t) => t.active) ?? fresh[0];
    if (!target) await wait(120);
  }
  debugLog("openInArdia", "target", { found: Boolean(target), attempts });

  if (!target) {
    const raised = await focusArdia();
    debugLog("openInArdia", "result", {
      raised,
      path: "no-target-focus",
      ms: Date.now() - started,
    });
    return raised;
  }

  const raised = target.window ? await focusArdiaWindow(target.window) : await focusArdia();
  if (raised) {
    await call("tabs.focus", { tab: target.id }).catch((e) =>
      debugLog("openInArdia", "tabs-focus-failed", { message: redactMessage(errorText(e)) }),
    );
    debugLog("openInArdia", "result", {
      raised: true,
      path: "window-management",
      ms: Date.now() - started,
    });
    return true;
  }

  // Window management unavailable: try native CLI confirmation directly.
  try {
    await call("tabs.focus", { tab: target.id });
    debugLog("openInArdia", "result", {
      raised: true,
      path: "tabs.focus",
      ms: Date.now() - started,
    });
    return true;
  } catch (e) {
    debugLog("openInArdia", "tabs-focus-failed", { message: redactMessage(errorText(e)) });
    if (target.window) {
      await call("windows.focus", { window: target.window }).catch((err) =>
        debugLog("openInArdia", "cli-window-focus-failed", {
          message: redactMessage(errorText(err)),
        }),
      );
    }
    debugLog("openInArdia", "result", {
      raised: false,
      path: "cli-fallback",
      ms: Date.now() - started,
    });
    return false;
  }
}

/**
 * New Tab quick action.
 *
 * Uses Ardia's own menu command `run newTab` (same as the Raycast original): it opens a new
 * tab AND focuses the "Search or enter address" command bar. The lower-level `new_tab`
 * socket method only creates a blank tab without focusing the command bar.
 *
 * The window is raised first through Vicinae's window manager so the command bar is
 * immediately visible, even when Ardia was in the background.
 */
export async function openNewTab(): Promise<boolean> {
  const windows = windowsOf(await call<WindowsResult>("windows").catch(() => [] as WindowInfo[]));
  const targetWindow = pickWindow(windows);
  debugLog("openNewTab", "start", { hasWindow: Boolean(targetWindow) });

  if (!targetWindow) {
    // No Ardia window open: create one (with the command bar focused) and raise it.
    const created = await call<unknown>("windows.create", {});
    const windowId = createdWindowId(created);
    const raised = windowId ? await focusArdiaWindow(windowId) : true;
    debugLog("openNewTab", "created-window", { hasWindowId: Boolean(windowId), raised });
    return raised;
  }

  let raised = await focusArdiaWindow(targetWindow.id);
  if (!raised) raised = await focusArdia();

  // `run newTab` itself opens the tab and focuses the command bar; do not call `tabs.focus`
  // afterwards — that resets native focus to the tab and dismisses the command bar.
  await call("run", { command: "newTab", window: targetWindow.id });
  debugLog("openNewTab", "result", { raised });
  return raised;
}

/**
 * Run a built-in Ardia menu command (newTab / newWindow / newIncognitoWindow) and raise Ardia.
 * Raises an existing Ardia window first so a newly created window appears in front, then
 * focuses Ardia again and returns the post-command focus result.
 */
export async function runMenuCommand(
  command: "newTab" | "newWindow" | "newIncognitoWindow",
): Promise<boolean> {
  await focusArdia();
  await call("run", { command });
  const raised = await focusArdiaWindow();
  debugLog("runMenuCommand", "result", { command, raised });
  return raised;
}
