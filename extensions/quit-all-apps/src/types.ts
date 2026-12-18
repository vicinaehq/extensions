/**
 * Preference values as delivered by Vicinae (checkboxes are booleans,
 * dropdowns and text fields are strings).
 */
export interface QuitPreferences {
  "excluded-apps"?: string;
  "grace-period"?: string;
  "force-quit"?: boolean;
  "confirm-before-quit"?: boolean;
}

/** A running application that can be asked to quit. */
export interface AppTarget {
  /** Human readable name shown in feedback. */
  name: string;
  /** Process IDs belonging to the app; used for liveness checks and force quit. */
  pids: number[];
  /** macOS bundle identifier. */
  bundleId?: string;
  /** Linux: compositor/window-manager window identifiers to close. */
  windows?: string[];
  /** Linux: systemd user unit (app-*.scope / app-*.service) the app runs in. */
  unit?: string;
  /** Extra strings (window class, app id, executable path) used for exclusion matching. */
  aliases?: string[];
}

/** Platform specific implementation. All methods must be non-blocking and parallel. */
export interface Driver {
  /** Short label used in error messages, e.g. "Hyprland". */
  label: string;
  /** List candidate applications (core system processes already removed). */
  listApps(): Promise<AppTarget[]>;
  /** Ask every app to quit gracefully, concurrently. Must not wait for the apps to exit. */
  closeApps(apps: AppTarget[]): Promise<void>;
  /** Forcibly terminate apps, concurrently. */
  forceApps(apps: AppTarget[]): Promise<void>;
}

export interface QuitResult {
  /** Apps that exited after the graceful request. */
  closed: AppTarget[];
  /** Apps that only exited after being force quit. */
  forced: AppTarget[];
  /** Apps that are still running (blocked by a save dialog, minimized to tray, ...). */
  remaining: AppTarget[];
  /** Apps deliberately left alone (user exclusions). */
  skipped: AppTarget[];
}

/** An error whose title and message can be shown to the user as-is. */
export class UserFacingError extends Error {
  readonly title: string;

  constructor(title: string, message: string) {
    super(message);
    this.name = "UserFacingError";
    this.title = title;
  }
}
