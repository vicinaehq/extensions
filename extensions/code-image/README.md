# Code Image

Turn code snippets into syntax-highlighted PNG and SVG images, fully offline, right inside Vicinae.

![Code Image export](docs/screenshots/default-ts.png)

## Features

- **Live Preview** - The image updates in the form as you type or change options
- **Themes** - 13 theme families (Catppuccin, GitHub, Rosé Pine, One, Kanagawa, Night Owl, Material, Ayu, Gruvbox, Everforest, Solarized, Vitesse, Mono), each with a dark and a light variant
- **Languages** - 62 languages with automatic detection from the code or a filename title, plus a manual override
- **Fonts** - 9 bundled monospaced fonts, with optional programming ligatures
- **Frames** - Gradient background, transparent background, or just the code block
- **Width Control** - Auto-fit, presets up to 4K, or a custom width up to 16,384 px. Long lines wrap or widen the image; text is never cut off
- **Exports** - Copy PNG, save PNG, or save SVG (text converted to outlines) at 1×–4× scale
- **Quick Copy** - Turn the code on your clipboard into an image without opening a window
- **Offline** - No network access and no browser; rendering uses Shiki and resvg (WebAssembly)

## Commands

| Command                     | Title                     | Description                                                                                  |
| --------------------------- | ------------------------- | -------------------------------------------------------------------------------------------- |
| `create-code-image`         | Create Code Image         | Style a snippet with a live preview, then copy or save it as PNG or SVG                      |
| `create-from-selected-text` | Create from Selected Text | Open the editor with code selected in another app                                            |
| `quick-copy-code-image`     | Quick Copy Code Image     | Render the code on the clipboard with your saved look and copy the PNG back to the clipboard |

### Create from Selected Text

Select code in another app and run **Create from Selected Text** in Vicinae. You can assign the command a hotkey to open the editor directly. The command uses Vicinae’s selection API and ignores the clipboard prefill preference. If the app or desktop doesn’t expose the selection, the editor opens blank so you can paste the code.

### Keyboard Shortcuts

| Action                       | Shortcut                       |
| ---------------------------- | ------------------------------ |
| Copy PNG to Clipboard        | `Ctrl+Enter` or `Ctrl+Shift+C` |
| Save PNG                     | `Ctrl+S`                       |
| Save SVG                     | `Ctrl+Shift+S`                 |
| Show Full-Size Preview       | `Ctrl+Y`                       |
| Show Saved File              | `Ctrl+O`                       |
| Open Extension Settings      | `Ctrl+,`                       |
| Reset Appearance to Defaults | `Ctrl+Shift+R`                 |

The editor form keeps per-image choices (theme, dark mode, line numbers, frame, padding, width) and remembers them between sessions. Everything else lives in the preferences below.

## Preferences

| Preference     | Type      | Default        | Description                                                                                                             |
| -------------- | --------- | -------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Font           | Dropdown  | JetBrains Mono | JetBrains Mono, Adwaita Mono, Cascadia Code, Commit Mono, Fira Code, Geist Mono, Hack, IBM Plex Mono or Source Code Pro |
| Font Size      | Dropdown  | 15 px          | Code font size, 12–32 px                                                                                                |
| Ligatures      | Checkbox  | On             | Join symbols such as `=>` and `!=` into ligatures                                                                       |
| Line Spacing   | Dropdown  | Normal         | Compact (1.4), Normal (1.6) or Relaxed (1.85)                                                                           |
| Window Buttons | Dropdown  | Colored        | Colored, Graphite or None                                                                                               |
| Corner Radius  | Dropdown  | Medium         | Square, Small, Medium or Large                                                                                          |
| Drop Shadow    | Checkbox  | On             | Shadow under the code window                                                                                            |
| Export Scale   | Dropdown  | 2×             | Pixel density of exported PNGs                                                                                          |
| Preview Size   | Dropdown  | Standard       | Size of the live preview in the form                                                                                    |
| Tab Width      | Dropdown  | 4 spaces       | Spaces per tab character                                                                                                |
| Clipboard      | Checkbox  | On             | Prefill Create Code Image with clipboard text                                                                           |
| Save Location  | Directory | Pictures       | Folder for saved files (XDG Pictures on Linux, then `~/Pictures`, `~/Downloads` or home)                                |

Preference changes apply the next time a command starts.

## Screenshots

### Code Block Only

![Code block only](docs/screenshots/code-block-only.png)

### Bundled Fonts

![Bundled fonts](docs/screenshots/fonts.png)

## Requirements

Code Image runs on Linux and Windows. Saving PNG and SVG files works without a clipboard tool.

To copy an image directly into another app, Code Image uses the following tools.

- **Linux (Wayland)** — Install `wl-clipboard` for `wl-copy`.
- **Linux (X11)** — Install `xclip`.
- **Windows** — Code Image uses Windows PowerShell (`powershell.exe`) with `System.Windows.Forms` to copy the PNG and a bitmap for older apps.

If no clipboard tool is available, Code Image copies a file reference and shows a notice. You can paste the file into a file manager or another app that accepts files.

On Linux, `fontconfig` is optional. Its `fc-match` tool finds system fonts for characters missing from the bundled fonts, such as CJK characters. For colour emoji, install a CBDT font such as Noto Color Emoji.

## Installation

```bash
cd extensions/code-image
npm install
npm run build
```

## Development

```bash
npm run dev        # Development mode with live reload
npm run build      # Production build
npm run typecheck  # TypeScript checks
npm run lint       # vici lint
npm test           # Rendering pipeline tests in plain Node
npm run samples    # Render sample images to ./samples-out
```

## Notes

- **Preview size** - The form column is about 385 px wide, so wide images look small in the inline preview. Use Show Full-Size Preview to inspect details; exports are unaffected
- **Large images** - Exports above 100 megapixels lower the export scale automatically (4× → 1×) with a notice. Nothing is cropped
- **Bundled fonts only** - resvg-wasm cannot read system fonts or make bold from variable fonts, so the code font is one of the bundled ones. Fira Code has no italic face, so italics are slanted synthetically
- **Emoji** - Colour emoji need a CBDT font. Without one, emoji are drawn in monochrome if a font covers them, or as boxes with a notice
- **Complex scripts** - Arabic, Indic and right-to-left text are measured approximately

## Credits

Bundled fonts, unmodified, each with its licence in `assets/fonts/<font>/`:

| Font                                                              | Version | Licence              |
| ----------------------------------------------------------------- | ------- | -------------------- |
| [JetBrains Mono](https://github.com/JetBrains/JetBrainsMono)      | 2.304   | SIL OFL 1.1          |
| [Adwaita Mono](https://gitlab.gnome.org/GNOME/adwaita-fonts)      | 51.0    | SIL OFL 1.1          |
| [Cascadia Code](https://github.com/microsoft/cascadia-code)       | 2407.24 | SIL OFL 1.1          |
| [Commit Mono](https://github.com/eigilnikolajsen/commit-mono)     | 1.143   | SIL OFL 1.1          |
| [Fira Code](https://github.com/tonsky/FiraCode)                   | 6.2     | SIL OFL 1.1          |
| [Geist Mono](https://github.com/vercel/geist-font)                | 1.9.2   | SIL OFL 1.1          |
| [Hack](https://github.com/source-foundry/Hack)                    | 3.003   | MIT + Bitstream Vera |
| [IBM Plex Mono](https://github.com/IBM/plex)                      | 2.5.0   | SIL OFL 1.1          |
| [Source Code Pro](https://github.com/adobe-fonts/source-code-pro) | 2.042   | SIL OFL 1.1          |

`assets/resvg.wasm` is the unmodified WebAssembly build from [`@resvg/resvg-wasm`](https://www.npmjs.com/package/@resvg/resvg-wasm) 2.6.2, licensed under MPL-2.0 ([source](https://github.com/thx/resvg-js/tree/v2.6.2)). The licence and source notice ship next to it in `assets/resvg-LICENSE.txt`. Highlighting uses [Shiki](https://shiki.style) and language detection uses [highlight.js](https://highlightjs.org).

## License

MIT
