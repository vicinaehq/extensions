import { spawn } from "node:child_process";
import { Action, closeMainWindow, Icon, open, showToast, Toast, type Application } from "@vicinae/api";
import type { ComponentProps } from "react";
import { getPreferences } from "../lib/preferences";

/** How long to wait for xdg-open to report a failure before assuming the handler launched. */
const XDG_OPEN_GRACE_MS = 3000;

/**
 * Runs `xdg-open target`. Resolves once the handler is launched (xdg-open exited 0, or is still
 * running after the grace period, as some handlers keep it attached). Rejects if xdg-open is
 * missing or exits non-zero.
 */
function xdgOpen(target: string): Promise<void> {
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve();
    };
    const child = spawn("xdg-open", [target], { detached: true, stdio: "ignore" });
    const timer = setTimeout(() => done(), XDG_OPEN_GRACE_MS);
    child.once("error", (error) => done(error));
    child.once("exit", (code) => done(code === 0 ? undefined : new Error(`xdg-open exited with code ${code}`)));
    child.unref();
  });
}

/**
 * Opens a URL or file outside Vicinae.
 *
 * Vicinae's own `open()` (0.30.1) resolves handlers from the system `mimeinfo.cache` and can ignore
 * the user's default in `~/.config/mimeapps.list` (e.g. it opens Chrome while Firefox is the
 * default browser). So, unless an explicit app is given, this goes through `xdg-open`, which
 * honours the desktop's defaults, and only falls back to Vicinae's `open()` if xdg-open fails.
 */
export async function openExternal(target: string, app?: Application | string): Promise<void> {
  if (app) {
    await open(target, app);
    return;
  }
  try {
    await xdgOpen(target);
  } catch (error) {
    console.warn("when-is: xdg-open failed, falling back to Vicinae open()", error);
    await open(target);
  }
}

/** Opens a web URL with the browser chosen in preferences, or the desktop's default browser. */
export async function openUrl(url: string): Promise<void> {
  await openExternal(url, getPreferences().browser);
}

/** Drop-in replacement for `Action.OpenInBrowser` that uses {@link openUrl}. */
export function OpenUrlAction(props: { title: string; url: string; shortcut?: ComponentProps<typeof Action>["shortcut"] }) {
  return (
    <Action
      title={props.title}
      icon={Icon.Link}
      shortcut={props.shortcut}
      onAction={async () => {
        try {
          await openUrl(props.url);
          await closeMainWindow();
        } catch (error) {
          await showToast({
            style: Toast.Style.Failure,
            title: "Couldn't open the browser",
            message: error instanceof Error ? error.message : String(error),
          });
        }
      }}
    />
  );
}
