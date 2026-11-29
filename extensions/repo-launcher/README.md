# Repo Launcher

A [Vicinae](https://vicinae.com) extension that finds the git repositories in your project folders and opens them in your editor, a terminal, or Herdr.

## Usage

Run **Search Repos** (or type `code`) from Vicinae and search by repo name or path.

| Action | Key |
|---|---|
| Open in editor (VS Code by default) | `Enter` |
| Open in terminal | `Ctrl+T` or `Shift+Enter` |
| Open in Herdr (if enabled) | `Ctrl+H` |
| Show in file manager | `Ctrl+O` |
| Copy path | `Ctrl+Shift+C` |

`Ctrl+B` shows all actions.

## Preferences

| Preference | Default | Notes |
|---|---|---|
| Search Folders | `~/Projects` | Comma-separated; `~` is expanded |
| Max Depth | `5` | Folder levels scanned below each search folder |
| Ignored Folders | `node_modules, vendor, target, …` | Folder names skipped while scanning |
| Editor | Visual Studio Code | Any installed app |
| Terminal Command | *(empty)* | e.g. `kitty --directory {path}`; empty uses the Vicinae default terminal. Run without a shell. |
| Herdr | off | Adds the "Open in Herdr" action; needs `herdr-app` on your `PATH` |
| Herdr Opens As | New tab | New tab, new space, split right or split down |

## Requirements

- Your editor, and the terminal named in **Terminal Command** if set.
- `herdr-app`, only if the Herdr action is enabled.

## Development

```sh
npm install
npm run dev     # live reload in a running Vicinae
npm run build   # install into Vicinae
```
