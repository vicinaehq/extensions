# Web Apps

Install websites as standalone apps. Each web app gets its own launcher, opens in a Chromium-based browser's app mode (its own window, no tabs or toolbar), and shows its own icon in your dock or taskbar.

## Commands

- **Install Web App**: enter a URL. The name is filled in from the site, and you pick the browser and profile to open it with.
- **Manage Web Apps**: edit, refresh the icon of, or remove installed web apps. **Refresh Missing Icons** retries every app that has no icon yet.

## Opening links in web apps

Turn on **Link Handling** from the actions in Manage Web Apps, and links you open from other apps (a terminal, a chat app, your mail) open in the matching web app instead of a browser tab. Choose which apps take their site's links with **Open links to this site in the app** in the app's form, or **Open Links in App** (`Ctrl+L`) in Manage Web Apps.

- A link matches an app by host, ignoring a leading `www.`. When several apps share a host, an app whose URL has a longer path only takes links under that path.
- Every other link goes to the browser that was your default when you turned link handling on. Turning it off makes that browser the default again.
- Links clicked inside a browser stay in the browser: the browser opens them itself.
- An app window opened from a link starts on that link, so its window class doesn't match the launcher's and some docks show it under the browser's icon.

It works by making a generated script, `~/.local/share/web-apps/open-link`, the default handler for http and https links (`~/.local/share/applications/web-apps-link-router.desktop`, set with `xdg-mime`, which needs `xdg-utils`). The script runs without Vicinae and is rewritten whenever web apps change.

## Icons

Icons are taken from, in order:

1. The site itself: its web app manifest, Apple touch icons and favicons, best quality first.
2. Icons the browser profile has already saved for the site. Many sites block automated requests or hide their icons behind a login, but the browser fetched them while you were signed in.

If neither works, the app gets a generic icon. Open the app once so the browser saves the site's icon, then use **Refresh Icon**.

## Supported browsers

Google Chrome, Chromium, Brave, Brave Origin, Microsoft Edge and Vivaldi, found on your `PATH` (Brave Origin launchers use `/opt/brave-origin-bin/brave-origin` directly when it exists, bypassing the `/usr/bin` wrapper). Launchers run a browser found on `PATH` by its name, not its full path, so they keep working if the browser moves to another `PATH` directory. Firefox is not supported because it has no app mode.

The launcher's `StartupWMClass` is set to the window class Chromium gives app windows (`<browser>-<host>__<path>-<profile>`), so docks match windows to the right launcher.

## Files

- Launchers: `~/.local/share/applications/webapp-<name>.desktop`
- Icons: `~/.local/share/web-apps/icons/`
- Link router (while link handling is on): `~/.local/share/web-apps/open-link` and `~/.local/share/applications/web-apps-link-router.desktop`

Launchers live outside the extension, so your web apps keep working if you uninstall it. Existing `webapp-*.desktop` launchers with an `X-WebApp-URL` key are picked up automatically.
