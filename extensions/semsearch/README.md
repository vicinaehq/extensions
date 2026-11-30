# SemSearch (Vicinae Extension)

100% local multimodal semantic search for Linux powered by **EmbeddingGemma 2**, connecting Vicinae to [`semsearch`](https://github.com/m24ih/krunner-semantic-search).

## Features

- **Unified Multimodal Search:** Query across documents, Obsidian notes, photos, screenshots (OCR), videos, and audio in one search bar.
- **Category Filters:** Filter results by `Obsidian`, `Images & OCR`, `Videos`, `Audio`, `PDFs`, `Documents`, or `Code`.
- **Deep Location Jump:** Open PDFs at the matched page (`okular -p`), videos/audio at the matched timestamp (`mpv --start=`), and Obsidian notes via `obsidian://open`.
- **100% Local & Private:** Zero cloud API calls; all indexing and query inference runs on your machine.

## Prerequisites

Install and start the `semsearch` local backend (`semsearch` + `semsearch-daemon`) from [m24ih/krunner-semantic-search](https://github.com/m24ih/krunner-semantic-search):

```bash
# 1. Start the local daemon (default: http://127.0.0.1:47821)
systemctl --user enable --now semsearch-daemon.service

# 2. Run initial indexing
semsearch index
```

## Preferences

- **Daemon URL:** Local HTTP endpoint of `semsearch-daemon` (defaults to `http://127.0.0.1:47821`).
