import type { AppTarget } from "./types";

/**
 * Core system processes and UI shell components that must never be closed.
 * Everything is matched case-insensitively against the app name and its aliases.
 */

/** Always protected, on every platform. */
const ALWAYS = ["vicinae"];

/** macOS: process names / bundle IDs. Finder cannot be quit and the rest are the desktop shell. */
const MACOS = [
  "finder",
  "dock",
  "systemuiserver",
  "loginwindow",
  "windowserver",
  "controlcenter",
  "notificationcenter",
  "usernotificationcenter",
  "securityagent",
  "coreservicesuiagent",
  "screensaverengine",
  "airplayuiagent",
  "talagent",
  "universalaccessd",
  "com.apple.finder",
  "com.apple.dock",
  "com.apple.systemuiserver",
  "com.apple.loginwindow",
  "com.apple.controlcenter",
  "com.apple.notificationcenterui",
];

/** Windows: process names (without .exe). */
const WINDOWS = [
  "explorer",
  "dwm",
  "csrss",
  "winlogon",
  "wininit",
  "services",
  "lsass",
  "svchost",
  "smss",
  "system",
  "idle",
  "registry",
  "fontdrvhost",
  "sihost",
  "ctfmon",
  "taskhostw",
  "runtimebroker",
  "applicationframehost",
  "shellexperiencehost",
  "startmenuexperiencehost",
  "searchhost",
  "searchapp",
  "searchui",
  "textinputhost",
  "lockapp",
  "securityhealthsystray",
  "securityhealthservice",
  "msmpeng",
  "audiodg",
  "spoolsv",
  "wudfhost",
  "dllhost",
  "conhost",
  "widgets",
  "widgetservice",
];

/** Windows: install locations that only host shell components. */
const WINDOWS_PATH_FRAGMENTS = ["\\windows\\systemapps\\", "\\windows\\immersivecontrolpanel\\"];

/** Linux: shells, panels, bars, portals, agents and input methods. Substring match. */
const LINUX = [
  "gnome-shell",
  "org.gnome.shell",
  "plasmashell",
  "org.kde.plasmashell",
  "krunner",
  "kwin",
  "xdg-desktop-portal",
  "polkit",
  "gnome-keyring",
  "xfdesktop",
  "xfce4-panel",
  "lxqt-panel",
  "waybar",
  "eww",
  "dunst",
  "mako",
  "swaync",
  "swaybg",
  "hyprpaper",
  "hyprlock",
  "swaylock",
  "swayidle",
  "ibus",
  "fcitx",
  "at-spi",
  "pipewire",
  "wireplumber",
  "gvfs",
  "tracker-miner",
  "evolution-data-server",
  "xwaylandvideobridge",
  "autostart",
  "app-dbus-",
];

function normalize(value: string): string {
  return value.toLowerCase();
}

function candidates(app: AppTarget): string[] {
  return [app.name, app.bundleId, ...(app.aliases ?? [])]
    .filter((value): value is string => Boolean(value))
    .map(normalize);
}

/** Is this app part of the operating system / desktop shell, or Vicinae itself? */
export function isProtected(app: AppTarget, platform: NodeJS.Platform): boolean {
  const names = candidates(app);

  if (names.some((name) => ALWAYS.some((needle) => name.includes(needle)))) return true;

  switch (platform) {
    case "darwin":
      return names.some((name) => MACOS.includes(name));
    case "win32": {
      const exact = names.some((name) => WINDOWS.includes(name.replace(/\.exe$/, "")));
      const byPath = names.some((name) =>
        WINDOWS_PATH_FRAGMENTS.some((fragment) => name.replaceAll("/", "\\").includes(fragment)),
      );
      return exact || byPath;
    }
    default:
      return names.some((name) => LINUX.some((needle) => name.includes(needle)));
  }
}

/** Did the user ask to keep this app open? Exact (case-insensitive) match on any name. */
export function isUserExcluded(app: AppTarget, excluded: string[]): boolean {
  if (excluded.length === 0) return false;
  const names = candidates(app).map((name) => name.replace(/\.(exe|app)$/, ""));
  return excluded.some((entry) => names.includes(entry.replace(/\.(exe|app)$/, "")));
}
