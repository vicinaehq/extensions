# Quit All Apps

Close every open application in one command, on macOS, Windows and Linux.

All apps are asked to quit **at the same time** (one batched call, or one concurrent call per app), and the command returns the moment the last one has exited rather than waiting out a fixed delay.

## What gets closed

Only user applications. The following are always left alone:

- **Vicinae** itself, this extension's process, and whatever launched Vicinae.
- **Core system and desktop-shell processes**: Finder, Dock and SystemUIServer on macOS; Explorer, DWM and the shell hosts on Windows; GNOME Shell, Plasma, panels, bars, portals, polkit and input methods on Linux.

Apps are closed gracefully, so they can show their own "save changes?" dialogs. An app that is waiting on such a dialog (or is minimized to the tray) is reported as still running instead of being killed, unless you opt in to force quitting.

## Preferences

| Preference | Default | Description |
| --- | --- | --- |
| Keep Open | _empty_ | Comma-separated app names to never quit, e.g. `Slack, Spotify`. Matches app names, window classes and bundle IDs, case-insensitively. |
| Grace Period | 5 seconds | How long to wait for apps to exit before reporting (or force quitting) the ones still running. |
| Force Quit Stragglers | off | After the grace period, kill apps that are still running. Unsaved work in those apps is lost. |
| Confirm Before Quitting | off | Show the list of apps and ask before closing anything. |

## How it works on each platform

| Platform | Listing | Closing |
| --- | --- | --- |
| macOS | System Events (visible, non-background apps) | `quit` Apple event per app, run concurrently |
| Windows | PowerShell: processes that own a visible window | `taskkill` (a normal window close request) per app, run concurrently |
| Linux (Hyprland) | `hyprctl clients -j` | one batched `hyprctl closewindow` call |
| Linux (Sway) | `swaymsg -t get_tree` | one batched `kill` call |
| Linux (niri) | `niri msg --json windows` | `niri msg action close-window` per window, concurrently |
| Linux (X11) | `wmctrl -lpx` | `wmctrl -ic` per window, concurrently |
| Linux (GNOME, KDE, others) | systemd user app scopes | one `systemctl --user kill --signal=SIGTERM` call |

On Linux the first source that matches your session is used; if it fails, the next one is tried.

## Requirements

- **macOS**: the first run asks for permission to control System Events (System Settings → Privacy & Security → Automation).
- **Windows**: Windows PowerShell (included with Windows).
- **Linux**: the CLI for your compositor (`hyprctl`, `swaymsg` or `niri`), `wmctrl` on X11, or `systemctl` for the systemd fallback. A clear error names whatever is missing.

## Known limitations

- Windows: modern (UWP / Store) apps are hosted by `ApplicationFrameHost`, which is protected, so they are not closed.
- Linux/X11: windows that don't advertise an owning PID cannot be tracked and are skipped.
- Linux/systemd fallback: only apps launched through the desktop's app scopes are found, and apps receive SIGTERM rather than a window close request.

## Development

```bash
npm install
npm run dev
```

Build for production:

```bash
npm run build
```

Lint the manifest, type-check and run the tests:

```bash
npm run lint
npm run typecheck
npm test
```
