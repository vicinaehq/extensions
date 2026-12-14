# Degoog

Search your [Degoog](https://github.com/degoog-org/degoog) instance directly from Vicinae.

## Setup

```sh
npm ci
npm run build
```

Open **Search Degoog** in Vicinae and set **Instance URL** in extension preferences, for example `http://localhost:4444` or `https://search.example.com`. Include any reverse-proxy base path. Use the canonical instance URL: API redirects are deliberately rejected to avoid forwarding credentials unexpectedly.

If your instance requires API-key authentication for searches, set the optional **API Key** to a server key issued by the instance administrator. This is not the settings password. The key is sent only in the Authorization header, never in browser URLs.

From Vicinae's main input, type `degoog`, select **Search Degoog**, press **Tab**, enter your query in the **Search query** argument, and press **Enter**. The command opens with that query and searches automatically. A command alias configured in Vicinae can be used instead of `degoog`.

The argument is optional: you can also open the command without a query and type in its search bar. Requests are debounced by 400 ms, cancelled when the query changes, and time out after 30 seconds. Select a result and press **Enter** to open it, **Shift+Enter** to toggle its details panel, or **Ctrl+O** to copy its URL. Actions also let you copy its URL, search in the browser, retry, or open preferences.

Enable **Detailed Results → Show result details by default** in extension preferences to display the selected result's title, description, and clickable URL in a side panel. You can also use **Show Result Details / Hide Result Details** in the actions menu to toggle the panel for the current session. Details use the search response only; the extension does not fetch the result page.

Your instance must have at least one web engine installed and enabled. This extension uses the native `POST /api/search` JSON endpoint with the instance's default engines; it does not require the SearX compatibility setting. It shows the first page of web results.

Bang commands and engine shortcuts such as `!jellyfin the matrix` (or `the matrix !jellyfin`) use `POST /api/command`. The plugin or engine shortcut must be installed and enabled on your instance. Structured command results appear in the list with the usual details and favicon support. HTML-only command panels instead show a result that opens the command in Degoog; Vicinae cannot render interactive plugin HTML. Unlike ordinary searches, commands never run automatically while typing or when supplied as a launcher argument. Press **Enter** on **Run Degoog Command** in the results view to execute one. Editing the query requires a new submission. Run only commands you trust; cancelling a request cannot undo actions already performed on the server.

Queries are sent to the configured instance, which forwards them to its enabled engines. Result favicons supplied by Degoog are loaded asynchronously by Vicinae, independently of the search request, with a globe fallback. Only favicon URLs on your configured instance are accepted; missing or invalid URLs use the globe. Your instance needs a favicon source enabled to supply icons. This extension does not persist search history or fetch favicons directly from third-party sites. Prefer HTTPS for remote instances, especially when using an API key.

## Development

```sh
npm run dev
npm run typecheck
npm test
npm run lint
```

See the repository's [extension guidelines](../../GUIDELINES.md) and [Vicinae documentation](https://docs.vicinae.com/extensions/introduction).

## Artwork licensing

The active icon, `assets/degoog-upstream.png`, is an unmodified copy of [Degoog's 512×512 logo](https://github.com/degoog-org/degoog/blob/a4ff7aa24f4830c177960769b70063ea4bcc43a7/src/public/images/degoog-logo.png), distributed under the upstream repository's GNU AGPL v3 license, reproduced in `assets/DEGOOG-LICENSE.txt`. The upstream source link identifies the exact revision used. This third-party artwork is not covered by the extension code's MIT license. No trademark endorsement is implied.

The previous user-supplied `assets/extension_icon.png` is preserved but unused. Its provenance remains unverified, so it is excluded from Git by this extension's `.gitignore` and is not part of the PR.
