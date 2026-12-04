# 4O2 Selection Tools

Select a passage in another app and run a command from Vicinae. The command sends the selection to 4O2 and displays the result. Choose **Copy Result** to put it on the clipboard.

| Command | Result | Maximum input |
| --- | --- | --- |
| Summarize Selection | Up to three short sentences in the original language | 6,000 UTF-8 bytes |
| Translate Selection to English | An English translation that preserves paragraph breaks | 2,000 UTF-8 bytes |

## First use

The first command opens 4o2.org in your default browser. Approve the connection once, then return to Vicinae. Both commands reuse the same local session for up to 30 days. You can revoke access anytime in [4O2 Connections](https://4o2.org/connections).

The extension receives approval on a temporary loopback port. Vicinae stores the access token in its OAuth token store and the matching P-256 signing key in extension LocalStorage. Selected text and results stay in the command view for copying or retrying. The extension keeps no passage history.

## Cancellation and retries

Choose **Cancel Request** to stop waiting for sign-in or a result. If the service is busy, the command shows how long to wait and keeps the selection available for retry.

For a fallback, set **Personal OpenAI API Key** in extension preferences. After a failed or canceled request, choose **Send Selection to OpenAI with Personal Key**. This sends the passage directly to OpenAI using GPT-4o mini and bills your OpenAI account. The 4O2 commands work without this preference.

## Build from source

From this extension directory, run:

```sh
npm ci
npm run lint
npm run build
```

To run the protocol tests with Bun installed, use `npm test`. The tests use a real loopback listener and a simulated Vicinae host and service responses.
