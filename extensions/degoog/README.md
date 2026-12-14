# Degoog for Vicinae

Search your [Degoog](https://github.com/degoog-org/degoog) instance directly from Vicinae, with result details and asynchronous favicons.

## Requirements

- A running Degoog instance with at least one web engine enabled.
- Installed plugins or engine shortcuts for bang commands.

## Setup

Open **Search degoog** and configure its preferences:

- **Instance URL:** full URL, including any base path, e.g. `http://localhost:4444`. Use HTTPS for remote instances and avoid redirecting URLs.
- **API Key:** optional server API key for protected instances—not the settings password.
- **Detailed Results:** show the details panel by default.

## Usage

Type `degoog` (or its command alias), select **Search degoog**, press **Tab**, enter a query, and press **Enter**. Alternatively, open the command and type in its search bar.

- **Enter:** open the selected result.
- **Shift+Enter:** toggle result details.
- **Ctrl+O:** copy the selected result's URL.

Bang commands such as `!jellyfin the matrix` require **Enter** on **Run Degoog Command** before execution. HTML-only plugin panels open in the browser instead of rendering in Vicinae. Only the first page of results is shown.

## Security Notes

- Queries go to your configured instance and its enabled engines. Search history is not saved by this extension.
- Favicons load from your instance without delaying the results list.
- Run only trusted commands; cancelling a request cannot undo server-side actions.

## Artwork License

The unmodified [Degoog logo](https://github.com/degoog-org/degoog/blob/a4ff7aa24f4830c177960769b70063ea4bcc43a7/src/public/images/degoog-logo.png) is covered by the upstream GNU AGPL v3 license, included in [assets/DEGOOG-LICENSE.txt](assets/DEGOOG-LICENSE.txt). Extension code is MIT-licensed.
