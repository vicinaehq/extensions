import { isProtected, isUserExcluded } from "./exclusions";
import { darwinDriver } from "./platforms/darwin";
import { linuxDriver } from "./platforms/linux";
import { windowsDriver } from "./platforms/win32";
import type { AppTarget, Driver, QuitResult } from "./types";
import { UserFacingError } from "./types";
import { getProtectedPids, isAppRunning, parseList, sleep } from "./utils";

/** How often liveness is checked while waiting. Small so the command returns as soon as the last app exits. */
const POLL_INTERVAL_MS = 100;

export function getDriver(platform: NodeJS.Platform = process.platform): Driver {
  switch (platform) {
    case "darwin":
      return darwinDriver;
    case "win32":
      return windowsDriver;
    case "linux":
      return linuxDriver;
    default:
      throw new UserFacingError(
        "Unsupported platform",
        `Quit All Apps supports macOS, Windows and Linux, but this system reports "${platform}".`,
      );
  }
}

export interface QuitOptions {
  excludedApps: string[];
  gracePeriodMs: number;
  forceQuit: boolean;
}

export function readOptions(prefs: {
  "excluded-apps"?: string;
  "grace-period"?: string;
  "force-quit"?: boolean;
}): QuitOptions {
  const grace = Number(prefs["grace-period"]);
  return {
    excludedApps: parseList(prefs["excluded-apps"]),
    gracePeriodMs: Number.isFinite(grace) && grace > 0 ? grace : 5000,
    forceQuit: prefs["force-quit"] === true,
  };
}

export interface Plan {
  targets: AppTarget[];
  skipped: AppTarget[];
}

/**
 * Split the running apps into the ones to quit and the ones to leave alone.
 * Core system processes, Vicinae, and this process's ancestors are dropped
 * entirely; user exclusions are reported as skipped.
 */
export function planQuit(
  apps: AppTarget[],
  options: Pick<QuitOptions, "excludedApps">,
  platform: NodeJS.Platform,
  protectedPids: Set<number>,
): Plan {
  const targets: AppTarget[] = [];
  const skipped: AppTarget[] = [];

  for (const app of apps) {
    if (app.pids.some((pid) => protectedPids.has(pid))) continue;
    if (isProtected(app, platform)) continue;
    if (isUserExcluded(app, options.excludedApps)) {
      skipped.push(app);
      continue;
    }
    targets.push(app);
  }
  return { targets, skipped };
}

/** Find every open app the command would quit (used for the confirmation prompt). */
export async function discover(
  options: Pick<QuitOptions, "excludedApps">,
  driver: Driver = getDriver(),
): Promise<Plan> {
  const apps = await driver.listApps();
  return planQuit(apps, options, process.platform, getProtectedPids());
}

/**
 * Ask every target to quit at once, wait (polling) until they exit or the
 * grace period ends, then optionally force quit whatever is left.
 */
export async function quitApps(
  plan: Plan,
  options: QuitOptions,
  driver: Driver = getDriver(),
): Promise<QuitResult> {
  const { targets, skipped } = plan;
  if (targets.length === 0) return { closed: [], forced: [], remaining: [], skipped };

  await driver.closeApps(targets);

  let remaining = targets.filter(isAppRunning);
  const deadline = Date.now() + options.gracePeriodMs;
  while (remaining.length > 0 && Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    remaining = remaining.filter(isAppRunning);
  }

  let forced: AppTarget[] = [];
  if (remaining.length > 0 && options.forceQuit) {
    const toForce = remaining;
    await driver.forceApps(toForce);
    await sleep(300);
    remaining = toForce.filter(isAppRunning);
    forced = toForce.filter((app) => !remaining.includes(app));
  }

  const closed = targets.filter((app) => !remaining.includes(app) && !forced.includes(app));
  return { closed, forced, remaining, skipped };
}
