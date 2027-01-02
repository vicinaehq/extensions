/**
 * Desktop / Wayland-compositor detection and focus-fallback messaging.
 *
 * Ardia for Vicinae raises windows through Vicinae's `WindowManagement` API, which
 * has a different backend per desktop:
 *   GNOME         → companion GNOME Shell extension (`vicinae@dagimg-dot`) over D-Bus
 *   Hyprland      → native IPC
 *   X11           → XCB / EWMH
 *   KDE Wayland   → D-Bus/KRunner API (upstream marks it brittle)
 *   Niri / Mango  → built-in providers
 *   other Wayland → no reliable way for Vicinae to raise another app's window
 *
 * When raising fails the Ardia action still succeeds; the commands show a HUD
 * asking the user to switch to Ardia, with a desktop-specific hint when we know
 * what would enable automatic focus (e.g. the GNOME extension).
 */

export type DesktopKind =
  "gnome" | "kde" | "hyprland" | "niri" | "mango" | "x11" | "other-wayland" | "unknown";

const has = (env: NodeJS.ProcessEnv, key: string): boolean => Boolean(env[key]?.trim());

const hasToken = (value: string, token: string): boolean =>
  value.split(":").some((part) => part.trim() === token);

/** True when the session runs on Wayland (XDG_SESSION_TYPE wins over WAYLAND_DISPLAY). */
export function isWayland(env: NodeJS.ProcessEnv = process.env): boolean {
  const session = (env.XDG_SESSION_TYPE ?? "").trim().toLowerCase();
  if (session === "wayland") return true;
  if (session === "x11") return false;
  return has(env, "WAYLAND_DISPLAY");
}

/** Classify the current Linux desktop / compositor from standard XDG environment variables. */
export function detectDesktop(env: NodeJS.ProcessEnv = process.env): DesktopKind {
  const desktops =
    `${env.XDG_CURRENT_DESKTOP ?? ""}:${env.XDG_SESSION_DESKTOP ?? ""}`.toLowerCase();

  if (hasToken(desktops, "hyprland") || has(env, "HYPRLAND_INSTANCE_SIGNATURE")) return "hyprland";
  if (hasToken(desktops, "niri") || has(env, "NIRI_SOCKET")) return "niri";
  if (hasToken(desktops, "mango")) return "mango";
  if (
    hasToken(desktops, "gnome") ||
    hasToken(desktops, "ubuntu") ||
    hasToken(desktops, "unity") ||
    hasToken(desktops, "pop") ||
    has(env, "GNOME_DESKTOP_SESSION_ID")
  ) {
    return "gnome";
  }
  if (hasToken(desktops, "kde") || hasToken(desktops, "plasma") || has(env, "KDE_FULL_SESSION")) {
    return "kde";
  }
  if (!isWayland(env)) {
    // XFCE, Cinnamon, MATE, LXQt, i3, … — Vicinae uses its built-in XCB provider.
    return has(env, "DISPLAY") || desktops.replace(/:/g, "").length > 0 ? "x11" : "unknown";
  }
  // Sway, river, COSMIC and other Wayland compositors without a Vicinae provider.
  return "other-wayland";
}

/**
 * HUD text shown when the action succeeded but Ardia could not be raised
 * automatically. `action` is the past-tense description, e.g. "Tab activated".
 */
export function focusFallbackHud(action: string, env: NodeJS.ProcessEnv = process.env): string {
  switch (detectDesktop(env)) {
    case "gnome":
      return `${action} — switch to Ardia (enable Vicinae's GNOME extension for auto-focus)`;
    case "kde":
      return `${action} — switch to Ardia (Vicinae's KDE focus support is limited)`;
    case "other-wayland":
      return `${action} — switch to Ardia (no Vicinae focus support on this compositor)`;
    default:
      return `${action} — switch to Ardia`;
  }
}
