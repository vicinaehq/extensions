<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/ardia-outline@dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="assets/ardia-outline.svg" />
    <img src="assets/ardia-outline.svg" width="140" alt="Ardia for Vicinae icon" />
  </picture>
</p>

[![CI](https://github.com/vedesh-padal/ardia-vicinae/actions/workflows/ci.yml/badge.svg)](https://github.com/vedesh-padal/ardia-vicinae/actions/workflows/ci.yml)

# Ardia for Vicinae

Native [Vicinae](https://vicinae.com) extension to control the [Ardia](https://ardia.dev) browser: tabs, tab groups, windows, profiles, containers, history, bookmarks, downloads, browser extensions and Air Traffic rules.

Source repository, tests and full docs: [github.com/vedesh-padal/ardia-vicinae](https://github.com/vedesh-padal/ardia-vicinae).

> **v1 — 16 commands.**
> Menu-bar is dropped (unsupported in Vicinae 0.31.3); AI tools/mentions are intentionally excluded from v1 (deferred until Vicinae supports approval enforcement on MCP and attachment/mention providers).
> Local cached favicons, monochrome outline icon, desktop-aware focus handling, and opt-in debug logging.

## Screenshots

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="screenshots/search-tabs-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="screenshots/search-tabs-light.png" />
    <img src="screenshots/search-tabs-light.png" width="49%" alt="Search Tabs showing tabs and local favicons for a demo profile" />
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="screenshots/tab-groups-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="screenshots/tab-groups-light.png" />
    <img src="screenshots/tab-groups-light.png" width="49%" alt="Tab Groups showing a tab group and its profile" />
  </picture>
</p>
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="screenshots/search-history-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="screenshots/search-history-light.png" />
    <img src="screenshots/search-history-light.png" width="49%" alt="Search History filtered to a demo profile" />
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="screenshots/search-bookmarks-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="screenshots/search-bookmarks-light.png" />
    <img src="screenshots/search-bookmarks-light.png" width="49%" alt="Search Bookmarks showing folders and bookmarks" />
  </picture>
</p>
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="screenshots/air-traffic-dark.png" />
    <source media="(prefers-color-scheme: light)" srcset="screenshots/air-traffic-light.png" />
    <img src="screenshots/air-traffic-light.png" width="49%" alt="Air Traffic Rules showing routing rules" />
  </picture>
</p>

_Captured with a temporary demo profile containing synthetic tabs, groups, history, bookmarks and rules — no personal browsing data. Light and dark variants are selected automatically; raw PNGs live in [`screenshots/`](screenshots/)._

## Requirements

- **Linux** — Wayland (primary) or X11. macOS/Windows are not targeted in v1.
- **Vicinae** ≥ 0.31.3 running (developed against v0.31.3).
- **Ardia** running, with its command-line tool `ardia` installed and control allowed in Ardia (`Settings › Plugins › Command Line` or `Settings › Advanced › Let programs control Ardia`). Tested with `ardia 0.12.4` at `~/.local/bin/ardia`.
- **Node.js** and npm for development.

## Desktop support (Linux)

The distro does not matter — the **desktop environment / Wayland compositor** does.
Wayland compositors only let privileged integrations raise another app's window, so
Ardia for Vicinae delegates raising/focusing to Vicinae's built-in
**WindowManagement** integration and inherits whatever Vicinae supports on your
desktop. The Ardia action itself always runs through the `ardia` CLI; if the window
cannot be raised, the command still succeeds and shows a “switch to Ardia” HUD with
a desktop-specific hint instead of failing.

| Desktop / compositor                                   | Automatic raising | How it works in Vicinae                                                                                                                                                                                                         |
| ------------------------------------------------------ | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **GNOME** (Wayland or X11)                             | ✅                | Needs Vicinae's companion **GNOME Shell extension** `vicinae@dagimg-dot`, installed, enabled and active. It exposes window management to Vicinae over D-Bus. Without it, commands still run but show the “switch to Ardia” HUD. |
| **X11** (XFCE, Cinnamon, MATE, LXQt, i3, KDE X11, …)   | ✅                | Built-in XCB/EWMH integration.                                                                                                                                                                                                  |
| **Hyprland**                                           | ✅                | Built-in native IPC.                                                                                                                                                                                                            |
| **Niri / Mango**                                       | ✅                | Built-in compositor providers in Vicinae.                                                                                                                                                                                       |
| **KDE Plasma Wayland**                                 | ⚠️                | Built-in D-Bus/KRunner API — upstream marks it as brittle. If focus fails you get the HUD.                                                                                                                                      |
| **Other Wayland compositors** (Sway, river, COSMIC, …) | ❌ / partial      | No reliable window-raising integration in Vicinae 0.31.3. Tabs/URLs still open and activate; switch to Ardia manually when prompted.                                                                                            |

Check the GNOME extension:

```bash
gnome-extensions info vicinae@dagimg-dot   # State: ACTIVE
```

If it is missing or disabled, install it from
[vicinaehq/gnome-extension](https://github.com/vicinaehq/gnome-extension) (recommended
by Vicinae's GNOME quickstart). Without an active integration, the HUD shown by
Vicinae explains what to do on your desktop: enable the GNOME extension, note KDE's
limited focus support, or switch manually on other Wayland compositors.

`@vicinae/api`'s `open(url, ardiaApp)` was tested as an alternative for **Open URL**:
on GNOME Wayland it opened the URL in Ardia's existing window (new active tab) but did
**not** raise Ardia, and it bypasses Ardia's `open_url` control method (Air Traffic
rules and last-used profile). Open URL therefore uses `ardia call open_url` +
Vicinae's `WindowManagement` focus with the HUD fallback.

## Implemented commands (16)

| Command                                             | Mode    | What it does                                                                                                                                                                                                        |
| --------------------------------------------------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Search Tabs** (`search-tabs`)                     | view    | All tabs across profiles, grouped by profile with cached site favicons; All / Top Apps / Pinned / Unpinned filters (persisted) with counts; activate, reload, pin (tack), mute, sleep, wake, send to device, close. |
| **Search Tabs and History** (`search-all`)          | view    | Open tabs and history in one list (debounced history search); activate tabs, open history in Ardia, copy URLs.                                                                                                      |
| **Search History** (`search-history`)               | view    | Search browsing history; Open in Ardia, Open in Default Browser, copy URL, remove with confirmation.                                                                                                                |
| **Search Bookmarks** (`search-bookmarks`)           | view    | Search bookmarks and folders; Open in Ardia, Open in Default Browser, copy URL, remove bookmark/folder with confirmation.                                                                                           |
| **Tab Groups** (`groups`)                           | view    | Nested groups with icon/colour/depth; show tabs; create (name, icon, colour, profile, URLs, pinned), edit, collapse/expand, pin, move to top, ungroup, close, delete.                                               |
| **Clean up Tabs** (`cleanup-tabs`)                  | view    | Preview duplicates (pinned & active protected), hosts with 2+ tabs, sleep-by-profile; close/sleep with confirmations.                                                                                               |
| **Recently Closed** (`recently-closed`)             | view    | Recently closed tabs, groups and windows across open profiles; reopen and raise the right window; copy URL.                                                                                                         |
| **New Window in Profile** (`new-window-in-profile`) | view    | Pick a profile to open and raise a new window, or open one in the profile's containers.                                                                                                                             |
| **Profiles** (`profiles`)                           | view    | Switch focused window to profile, new window, container submenu, set default, copy id, delete.                                                                                                                      |
| **Windows** (`windows`)                             | view    | List/focus/close/create windows; focused window tagged.                                                                                                                                                             |
| **Downloads** (`downloads`)                         | view    | List downloads with state-aware icons and actions: open, reveal in file manager (fallback via `showInFileBrowser`), keep, pause/resume/cancel, remove, clear all, copy source URL.                                  |
| **Browser Extensions** (`extensions`)               | view    | Per-profile extension list with description detail; enable/disable, pin/unpin, reload, open Chrome Web Store, copy ID, uninstall with confirmation.                                                                 |
| **Air Traffic Rules** (`air-traffic`)               | view    | List/add/edit/enable/disable/reorder/remove rules, test a URL and edit the Everything Else fallback; app picker uses app names on Linux.                                                                            |
| **Open URL** (`open-in-ardia`)                      | no-view | URL / search from argument, launch text or clipboard; uses the search-engine preference; honours Air Traffic via `open_url`; raises the new tab's window or shows the focus HUD.                                    |
| **New Tab** (`new-tab`)                             | no-view | Opens a tab via Ardia's `newTab` menu command (focuses the address bar) and raises Ardia.                                                                                                                           |
| **New Incognito Window** (`new-incognito-window`)   | no-view | Runs Ardia's `newIncognitoWindow` menu command and raises Ardia.                                                                                                                                                    |

## Preferences

| Preference                         | Type                     | Description                                                                                                                                                                  |
| ---------------------------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Ardia CLI Path** (`ardiaPath`)   | text field, optional     | Absolute path to the `ardia` binary (`~` is supported). Empty = auto-detect in `~/.local/bin`, `/usr/local/bin`, `/usr/bin`, `$XDG_BIN_HOME`, then the login shell's `PATH`. |
| **Search Engine** (`searchEngine`) | dropdown, default Google | Google, DuckDuckGo, Bing, Brave Search, Ecosia — used by Open URL for non-URL text.                                                                                          |
| **Debug Logging** (`debugLogging`) | checkbox, default off    | Writes diagnostic logs to Vicinae's extension log files. See [Debugging & logs](#debugging--logs).                                                                           |

## Debugging & logs

Vicinae captures each extension's `console` / stderr output under its support directory:

- `~/.local/share/vicinae/support/ardia/.vicinae/stderr.txt` — `console.warn` / `console.error` and debug logs.
- `~/.local/share/vicinae/support/ardia/.vicinae/stdout.txt` — `console.log` / `console.info`.

`vicinae logs -n 100` shows Vicinae lifecycle events (`Loaded extension ardia:…`, `Started …`, `Unloaded …`, worker exit) and Vicinae-side warnings, **not** extension `console.log` output.

Turn on **Debug Logging** in the extension preferences to log:

- `ardia` CLI operations (method/subcommand names only), durations, timeouts and errors;
- window focus/raise decisions (desktop detected, candidate count, matched-by-title, fallback path);
- failure toasts and app-list errors.

URLs and argument payloads (search queries, open URLs) are never logged; URL-like text in messages is redacted to `<url>`. Logs are local only; turn the preference off after diagnosing. If Ardia is waiting for its control-approval prompt, an `ardia` call can wait up to 60 s for approval before timing out.

## Development

```bash
npm ci --legacy-peer-deps
npm run build         # vici build — deploys to ~/.local/share/vicinae/extensions/ardia
npm run dev           # vici develop — watch/hot-reload session
npm run typecheck     # tsc --noEmit
npm run lint          # vici lint (manifest)
```

`vici build` deploys the extension into the running Vicinae instance without a restart. Open Vicinae and search for **Search Tabs**, **Tab Groups**, etc.

Tests, live smoke checks, formatting tooling and architecture notes live in the [source repository](https://github.com/vedesh-padal/ardia-vicinae).

## Source & docs

Full architecture notes, audit, backlog, changelog and development setup: [vedesh-padal/ardia-vicinae](https://github.com/vedesh-padal/ardia-vicinae).

## AI disclosure

This extension was developed with AI assistance under the maintainer's direction. The maintainer made the design decisions, reviewed the changes, and tested the extension on their Linux system with Vicinae and Ardia (including sanitized demo screenshots and read-only live smoke checks). Please report anything that looks wrong.

## Licence

MIT — see [LICENSE](LICENSE). This is a port of the MIT-licensed [Ardia extension for Raycast](https://github.com/raycast/extensions/tree/main/extensions/ardia) by nikow and contributors; see [NOTICE](NOTICE).
