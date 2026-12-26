const VIDEO_HOSTS = [
	"youtube.com",
	"youtu.be",
	"vimeo.com",
	"dailymotion.com",
	"twitch.tv",
	"twitter.com",
	"x.com",
	"instagram.com",
	"tiktok.com",
	"facebook.com",
];

export type LinkKind = "magnet" | "video" | "file";

/** Returns null when the input is not something we can download. */
export function classifyLink(input: string): LinkKind | null {
	const text = input.trim();
	if (/^magnet:\?.*xt=urn:bt(ih|mh):[a-z0-9]{32,}/i.test(text)) return "magnet";

	let url: URL;
	try {
		url = new URL(text);
	} catch {
		return null;
	}
	if (!["http:", "https:", "ftp:"].includes(url.protocol)) return null;

	const host = url.hostname.toLowerCase();
	const isVideo = VIDEO_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
	// A direct file on a video host (for example a CDN image) is still a file.
	const isDirectFile =
		/\.(zip|rar|iso|jpg|jpeg|png|pdf|torrent|tar|gz|7z)$/i.test(url.pathname);
	return isVideo && !isDirectFile ? "video" : "file";
}

export function magnetName(link: string): string | undefined {
	const query = link.slice(link.indexOf("?") + 1);
	return new URLSearchParams(query).get("dn") ?? undefined;
}
