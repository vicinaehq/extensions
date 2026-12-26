# Recoll Search for Vicinae

Search **inside** your documents from Vicinae: PDF, Word, Excel, PowerPoint, OpenDocument, email, Markdown, plain text and everything else [Recoll](https://www.recoll.org) can read.

![Search results with excerpts](docs/screenshots/search.png)

- Results appear while you type, with excerpts and page numbers next to them.
- Case and accents do not matter: `cafe` finds `Café`.
- Everything stays on your computer. The extension only runs Recoll's own `recollq` command.

## Setup

1. Install Recoll. On Debian, Ubuntu and Linux Mint:

   ```bash
   sudo apt install recollcmd poppler-utils antiword unrtf python3-lxml
   ```

   `recollcmd` has the command line tools; the others help Recoll read PDF and Office files. The `recoll` package with the graphical interface works too.

2. Choose what to index in `~/.recoll/recoll.conf`. Without this, Recoll indexes your whole home folder:

   ```ini
   topdirs = ~/Documents ~/Notes
   skippedNames+ = node_modules .venv
   ```

3. Create the index with `recollindex`. The first run can take a while.

The index is not updated by itself. Run `recollindex` regularly with cron or a systemd timer, or use **Update Index** in the action panel. Later runs only read new and changed files.

> **Do not index mounted cloud drives** (rclone, Google Drive and similar). Reading every file downloads it, and a stalled network mount can even keep a laptop from going to sleep. Leave them out of `topdirs` or add them to `skippedPaths`.

## Searching

| Query | Finds |
| --- | --- |
| `garden report` | documents with both words |
| `"garden report"` | the exact phrase |
| `garden OR park` | either word |
| `garden -budget` | documents without the word "budget" |
| `garden ext:pdf` | only PDF files |
| `garden dir:projects` | only in folders named "projects" |

See the [Recoll manual](https://www.recoll.org/usermanual/usermanual.html) for the full query language.

## Searching straight from the main window

Add the command to the fallbacks in `~/.config/vicinae/settings.json`. Then type your words in Vicinae's main window and press `Enter`, without opening the extension first:

```json
"fallbacks": ["@romanbaranovic/recoll-search:search-documents", "files:search"]
```

Fallbacks are offered when nothing else matches what you typed. If the command does not appear, check its ID with `vicinae cmd ls`.

## Actions

| Action | Shortcut |
| --- | --- |
| Open | `Enter` |
| Open With… | Vicinae's Open With shortcut |
| Show in File Browser | `Ctrl+Shift+F` |
| Copy Path | `Ctrl+Shift+C` |
| Update Index | |

## Preferences

- **Recoll Configuration Directory**: for an index outside `~/.recoll`.
- **Match the beginning of the last word**: finds "invoice" while you have only typed "invo".
- **Match other forms of a word**: uses the stemming languages of your index. Turn it off for languages Recoll cannot stem.

## Limitations

- Scanned documents without a text layer are not found unless Recoll is set up for OCR.
- Misspelled words are not corrected.

## Development

```bash
npm install
npm test
npm run build
```

The tests build a small temporary index when Recoll is installed.
