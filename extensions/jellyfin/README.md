# Jellyfin

Search, browse and play your Jellyfin libraries from Vicinae.

- Every library, with server-side search
- Continue Watching, Next Up and Recently Added
- Series, seasons, episodes, albums, playlists and collections
- Choose what Enter does: play or show details in the desktop app, or open in the browser
- Play on another device
- Open Jellyfin starts or focuses the desktop app
- Linux, macOS and Windows
- Now Playing remote control, watched and favorite toggles
- Server tasks for administrators

## Sign in

On first run it asks for your server address, checks it, then offers Quick Connect (a short code) or your username and password.
No API key is needed. The token is kept in Vicinae's local storage and revoked by Sign Out.

## Desktop app

Playing and showing titles in the app needs [Jellyfin Desktop](https://github.com/jellyfin/jellyfin-desktop), signed in to the same server.
If it is not found, set **Desktop App Path** in the extension settings, or set **Open Titles In** to the web browser.

## Credits

Inspired by the Raycast `jellyfin` extension by d2a (MIT). The Jellyfin logo is by the Jellyfin project,
licensed CC BY-SA 4.0 (https://github.com/jellyfin/jellyfin-ux).
