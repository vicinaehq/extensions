# WordLex Dictionary — Vicinae Extension

Search **150,000+ English words** with definitions, synonyms, antonyms, and semantic relations — fully offline, from the [Vicinae](https://github.com/vicinaehq/vicinae) launcher.

> **Platform support:** Linux only for now. WordLex also ships Windows and macOS builds, but this extension has not been tested there yet, so the store listing is limited to Linux.

## Commands

| Command | Description |
|---------|-------------|
| **Search Dictionary** | Searchable list with inline definitions, synonyms, antonyms, and examples |
| **Define Clipboard Word** | Look up the word in your clipboard or text selection |
| **Random Word** | Discover a random word — great for vocabulary building |

## Preferences

| Preference | Values | Default |
|------------|--------|---------|
| **Word Source** | Clipboard first, Selection first, Clipboard only, Selection only | Clipboard first |

On Linux, **selection** is the text you highlight with the mouse (primary selection); **clipboard** is what you copied with `Ctrl+C`. "First" modes fall back to the other source when the preferred one is empty. On platforms without a primary selection, the selection options may be unavailable; use a clipboard option there.

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| `Enter` | View full definition |
| `Cmd/Ctrl+Shift+C` | Copy definition |
| `Cmd/Ctrl+Shift+P` | Paste word into active app |
| `Cmd/Ctrl+W` | Open in Wiktionary |
| `Cmd/Ctrl+O` | Open in WordLex desktop app |

## Prerequisites

The [WordLex](https://github.com/vedesh-padal/wordlex) desktop app **v2.0.0+** must be installed, with the `wordlex` binary on your `PATH`.

→ [Download latest release](https://github.com/vedesh-padal/wordlex/releases)

### Linux

- **`.deb` / `.rpm`:** install normally; the package puts `wordlex` on `PATH`.
- **AppImage:** integrate it once so the `wordlex` command is available:
  ```bash
  ./WordLex_<version>_amd64.AppImage --install-cli
  ```
  Then **restart Vicinae** so it picks up the new `PATH` entry. If quitting and relaunching does not work, run:
  ```bash
  vicinae server --replace
  ```
- **Arch / other distros:** use the AppImage with `--install-cli` as above.

### Windows / macOS (not published yet)

WordLex ships installers for both. To try the extension manually:

- **Windows:** add `%LOCALAPPDATA%\WordLex` (NSIS) or `C:\Program Files\WordLex` (MSI) to `PATH`, and open WordLex once so it initializes its database.
- **macOS:** link the binary from `/Applications/WordLex.app/Contents/MacOS/wordlex` into a directory on `PATH`, or run it with `--install-cli`.

## How It Works

The extension shells out to the installed `wordlex` binary. It reuses the same SQLite database and query logic from the desktop app — zero data duplication.

```
wordlex --search-json <prefix>   → prefix search results as JSON
wordlex --cli-json <word>        → full word detail as JSON
wordlex --random-json            → random word detail as JSON
```

## Troubleshooting

- **"WordLex not found"** — the `wordlex` binary is not on Vicinae's `PATH`. Install WordLex, run the AppImage with `--install-cli`, and restart Vicinae.
- **"WordLex's database is not set up yet"** — open the WordLex app once so it initializes its local database, then retry.
- **"file is not a database"** — you are on an older WordLex build with a broken AppImage. Update to v2.0.0 or newer.

## Development

```bash
npm install       # install dependencies
npm run dev       # watch mode
npm run build     # production build
npm run lint      # eslint
npm run typecheck # tsc --noEmit
```

## License

MIT — [vedesh-padal](https://github.com/vedesh-padal)
