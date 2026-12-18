import { Alert, confirmAlert, getPreferenceValues, showToast, Toast } from "@vicinae/api";
import { discover, getDriver, quitApps, readOptions } from "./quit";
import type { AppTarget, QuitPreferences, QuitResult } from "./types";
import { UserFacingError } from "./types";
import { getErrorMessage } from "./utils";

function names(apps: AppTarget[], limit = 5): string {
  const unique = [...new Set(apps.map((app) => app.name))];
  const shown = unique.slice(0, limit).join(", ");
  return unique.length > limit ? `${shown} and ${unique.length - limit} more` : shown;
}

function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

async function showResult(result: QuitResult) {
  const quit = result.closed.length + result.forced.length;

  if (result.remaining.length > 0) {
    await showToast({
      style: Toast.Style.Failure,
      title: `Quit ${count(quit, "app")}, ${result.remaining.length} still running`,
      message: `Waiting on: ${names(result.remaining)}. They may be asking to save, or running in the tray. Enable "Force Quit Stragglers" to close them anyway.`,
    });
    return;
  }

  const details: string[] = [];
  if (result.forced.length > 0) details.push(`Force quit: ${names(result.forced)}`);
  if (result.skipped.length > 0) details.push(`Kept open: ${names(result.skipped)}`);

  await showToast({
    style: Toast.Style.Success,
    title: `Quit ${count(quit, "app")}`,
    message: details.join(". ") || undefined,
  });
}

export default async function Command() {
  const prefs = getPreferenceValues<QuitPreferences>();
  const options = readOptions(prefs);

  try {
    const driver = getDriver();
    const plan = await discover(options, driver);

    if (plan.targets.length === 0) {
      await showToast({
        style: Toast.Style.Success,
        title: "No applications to quit",
        message:
          plan.skipped.length > 0 ? `Kept open: ${names(plan.skipped)}` : "Nothing but system processes is running.",
      });
      return;
    }

    if (prefs["confirm-before-quit"]) {
      const confirmed = await confirmAlert({
        title: `Quit ${count(plan.targets.length, "application")}?`,
        message: `${names(plan.targets, 10)}${options.forceQuit ? "\n\nApps that don't close in time will be force quit and may lose unsaved work." : ""}`,
        primaryAction: { title: "Quit All", style: Alert.ActionStyle.Destructive },
      });
      if (!confirmed) return;
    }

    await showToast({
      style: Toast.Style.Animated,
      title: `Quitting ${count(plan.targets.length, "app")}...`,
    });

    await showResult(await quitApps(plan, options, driver));
  } catch (error) {
    console.error("Failed to quit applications:", error);
    if (error instanceof UserFacingError) {
      await showToast({ style: Toast.Style.Failure, title: error.title, message: error.message });
      return;
    }
    await showToast({
      style: Toast.Style.Failure,
      title: "Failed to quit applications",
      message: getErrorMessage(error),
    });
  }
}
