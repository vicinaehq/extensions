# qBittorrent

Watch and control torrents on one or more qBittorrent servers from Vicinae, in one list.

## Set up

Switch on the Web UI in qBittorrent, under Preferences, WebUI. Then open **Torrents**.

On Windows, qBittorrent 5.3 does not start the Web UI until a password is set there, even when sign-in is skipped for this computer.

- If qBittorrent is running on this computer at `127.0.0.1:8080`, it is offered as **This computer**. Press Enter to add it.
- For any other server choose **Add Server**, and enter a name, the address and how to sign in: an API key, a username and password, or nothing. The address may include a path, such as `https://example.com/qbittorrent`.

The connection is tested before the server is saved. API keys need qBittorrent 5.2 or newer and are made under Preferences, WebUI, API Key.

If a server refuses the sign-in, it is not tried again until you press **Try Again** or edit it, so that qBittorrent doesn't ban this computer.

Keys and passwords are kept in Vicinae's local storage. Vicinae encrypts that database only when its setting to encrypt sensitive data is on.

## Commands

| Command | What it does |
|---|---|
| Torrents | Every torrent with progress, speed and time left, and the total speed below. Peers, trackers, pause, resume, files, category, tags, speed limits and removal |
| Add Torrent | Magnet links, web links or `.torrent` files, to the server you pick |
| Quick Add Torrent | Sends the selected or copied magnet link to the last used server |
| Torrent Statistics | Speed graph, session and all-time totals, ratio, peers and free space, per server and combined |
| Manage Servers | Add, edit, test, reorder and remove servers |
| Transfer Status | Shows the combined speed beside the command |

There are also AI tools to list, add, pause and resume torrents.

**Open** and **Show in Folder** appear when the files can be reached from this computer. For a server elsewhere, give its download folder and the matching folder here.

## Credit

The list of features follows the [qBittorrent extension for Raycast](https://github.com/raycast/extensions/tree/main/extensions/qbittorrent) by pernielsentikaer, and the icon is from it (MIT). The action icons are drawn from [Lucide](https://lucide.dev), under the ISC licence.
