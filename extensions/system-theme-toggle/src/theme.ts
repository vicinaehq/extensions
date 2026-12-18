import { execFileSync } from "node:child_process";

type Platform = "mac" | "windows" | "linux";

/** Error with a user-facing title and message, safe to show in a toast. */
export class UserFacingError extends Error {
  constructor(
    public title: string,
    message: string,
  ) {
    super(message);
    this.name = "UserFacingError";
  }
}

/** Check whether an `execFileSync` failure means the binary is not installed. */
function isMissingBinary(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === "ENOENT";
}

function currentPlatform(): Platform {
  switch (process.platform) {
    case "darwin":
      return "mac";
    case "win32":
      return "windows";
    default:
      return "linux";
  }
}

function run(command: string, args: string[]): string {
  return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function runOrThrow(command: string, args: string[], failureTitle: string, failureMessage: string): string {
  try {
    return run(command, args);
  } catch (error) {
    if (isMissingBinary(error)) {
      throw new UserFacingError(
        "Missing system tool",
        `This extension requires the "${command}" command, which was not found on this system. Please install it and try again.`,
      );
    }
    throw new UserFacingError(failureTitle, failureMessage);
  }
}

function readMacTheme(): boolean {
  try {
    // `defaults read` fails when the key is unset, which means light mode.
    const out = run("defaults", ["read", "-g", "AppleInterfaceStyle"]);
    return out.toLowerCase().includes("dark");
  } catch (error) {
    if (isMissingBinary(error)) {
      throw new UserFacingError("Unsupported platform", 'Toggling the system theme requires the "defaults" command, which is only available on macOS.');
    }
    return false;
  }
}

function setMac(dark: boolean): void {
  // Source of truth: the AppleInterfaceStyle global.
  runOrThrow("defaults", ["write", "-g", "AppleInterfaceStyle", dark ? "Dark" : "Light"], "Failed to change the macOS theme", "The system refused to write the AppleInterfaceStyle preference.");
  // Disable auto switching so macOS doesn't flip back on its day/night schedule.
  runOrThrow("defaults", ["write", "-g", "AppleInterfaceStyleSwitchesAutomatically", "0"], "Failed to change the macOS theme", "The system refused to write the AppleInterfaceStyleSwitchesAutomatically preference.");
  // Best-effort nudge for already-running apps via System Events.
  try {
    run("osascript", [
      "-e",
      `tell application "System Events" to tell appearance preferences to set dark mode to ${dark}`,
    ]);
  } catch {
    // Ignore; the defaults write above is authoritative.
  }
}

function readWindowsTheme(): boolean {
  try {
    const out = run("reg", [
      "query",
      "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize",
      "/v",
      "AppsUseLightTheme",
    ]);
    const match = out.match(/0x([0-9a-fA-F]+)\s*$/m);
    const value = match ? parseInt(match[1], 16) : 1;
    return value === 0; // AppsUseLightTheme = 0 means dark mode
  } catch (error) {
    if (isMissingBinary(error)) {
      throw new UserFacingError("Unsupported platform", 'Toggling the system theme requires the "reg" command, which is only available on Windows.');
    }
    return false;
  }
}

function setWindows(dark: boolean): void {
  // AppsUseLightTheme/SystemUsesLightTheme: 1 = light theme, 0 = dark theme.
  const value = dark ? 0 : 1;
  runOrThrow(
    "reg",
    ["add", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize", "/v", "AppsUseLightTheme", "/t", "REG_DWORD", "/d", String(value), "/f"],
    "Failed to change the Windows theme",
    "The system refused to update the AppsUseLightTheme registry value.",
  );
  runOrThrow(
    "reg",
    ["add", "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize", "/v", "SystemUsesLightTheme", "/t", "REG_DWORD", "/d", String(value), "/f"],
    "Failed to change the Windows theme",
    "The system refused to update the SystemUsesLightTheme registry value.",
  );
  // Broadcast the change so the shell and open apps refresh.
  runOrThrow("rundll32", ["user32.dll,UpdatePerUserSystemParameters", "1", "True"], "Failed to refresh the Windows theme", "Could not broadcast the theme change to running apps. The change will apply on next login.");
}

function readLinuxTheme(): boolean {
  try {
    const out = run("gsettings", ["get", "org.gnome.desktop.interface", "color-scheme"]);
    return out.includes("prefer-dark");
  } catch (error) {
    if (isMissingBinary(error)) {
      throw new UserFacingError(
        "Missing system tool",
        'Toggling the system theme on Linux requires "gsettings", which is not installed. Install it with your package manager (e.g. "sudo dnf install gsettings-desktop-schemas" or "sudo apt install dconf-gsettings-backend") and try again.',
      );
    }
    return false;
  }
}

function setLinux(dark: boolean): void {
  // org.gnome.desktop.interface color-scheme is honored by GNOME 42+ and by
  // xdg-desktop-portal based apps. KDE Plasma 5 look-and-feel themes are not
  // covered by this setting (best-effort there).
  runOrThrow(
    "gsettings",
    ["set", "org.gnome.desktop.interface", "color-scheme", dark ? "prefer-dark" : "default"],
    "Failed to change the Linux theme",
    'The "org.gnome.desktop.interface" schema is not available, so gsettings refused the change. This works on GNOME 42+ and xdg-desktop-portal based desktops; other desktop environments are not supported yet.',
  );
}

export interface ToggleResult {
  platform: Platform;
  nowDark: boolean;
}

export function toggleSystemTheme(): ToggleResult {
  const platform = currentPlatform();

  switch (platform) {
    case "mac": {
      const nowDark = !readMacTheme();
      setMac(nowDark);
      return { platform, nowDark };
    }
    case "windows": {
      const nowDark = !readWindowsTheme();
      setWindows(nowDark);
      return { platform, nowDark };
    }
    default: {
      const nowDark = !readLinuxTheme();
      setLinux(nowDark);
      return { platform, nowDark };
    }
  }
}