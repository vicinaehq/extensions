# Raindrop for Vicinae

A [Vicinae](https://github.com/vicinaehq/vicinae) extension that searches your [Raindrop](https://raindrop.io) bookmarks and can move them to the trash.

![The Search Bookmarks command showing the newest bookmarks with their tags and domains](docs/screenshot.png)

Supported actions are opening selected bookmarks in the browser, copying them both as normal and Markdown links, opening them in the Raindrop web app, as well as deleting them. Use the dropdown next to the search bar to only search one collection, including its nested ones.

## Setup

You need [Node.js](https://nodejs.org).

```sh
npm install
npm run dev    # run the extension in development mode
npm run build  # build it and install it into Vicinae
```

On first launch, the extension asks for a Raindrop API token. Create an app in the [Raindrop integration settings](https://app.raindrop.io/settings/integrations) and copy its test token. The token can then be changed under the Vicinae settings.

## Search

You can use [Raindrop's search operators](https://help.raindrop.io/filters), for example:

- `#css` finds bookmarks with a tag
- `type:document` finds one type of content
- `"css grid"` finds an exact phrase
- `-word` leaves out bookmarks that contain a word

## Notes & Limitations

Deleted bookmarks are moved to the _Trash_ in Raindrop, where you can restore them.

<details>
<summary>How are bookmarks deleted, and what happens on slow connections?</summary>

All network requests are capped at a time limit of 15 seconds. Based on the semantics of the API, deleting a bookmark actually moves it to the _Trash_ collection first. A second deletion request for the same bookmark then removes it for good. To protect users from accidentally removing a bookmark permanently (e.g. when facing a slow network connection), the code always performs a check first to determine whether the bookmark _has already landed_ in the Trash. Some edge cases where a bookmark might not have been deleted are indicated in the UI.

</details>

<details>
<summary>Why a test token instead of OAuth2?</summary>

Raindrop also supports [OAuth2](https://developer.raindrop.io/v1/authentication/token), but a full login flow seems unjustified for a single search command. This extension uses a test token instead.

</details>

<details>
<summary>Why are there no website icons?</summary>

Unfortunately, Raindrop does not offer website icons in their responses. Querying them manually would probably cause a cascade of additional requests and thus introduce the need for an offline cache.

</details>

<details>
<summary>Why not allow for adding bookmarks as well?</summary>

A spotlight-like search is not really optimized for this. The [official browser extensions](https://help.raindrop.io/install-extension) suit this way better.
</details>

This implementation tries to follow Raindrop's [Terms & Guidelines](https://developer.raindrop.io/terms) as closely as possible, in particular:

- it always loads 50 items at once, the [maximum](https://developer.raindrop.io/v1/raindrops/multiple#common-parameters) allowed for the `perpage` parameter
- it refrains from automatically retrying failed 4xx requests (see <https://developer.raindrop.io/>)

Additionally, the code is checked against Vicinae's [extension publication and review rules](https://github.com/vicinaehq/extensions/blob/main/skills/extension-reviewer/SKILL.md).

## Contribution

There won't be any contribution guidelines for this project as of now. If you have suggestions on the code, just open up a PR!

## License

MIT

The icon comes from [Raindrop's app](https://github.com/raindropio/app), which is also MIT-licensed (Copyright (c) 2024 Rustem Mussabekov).
