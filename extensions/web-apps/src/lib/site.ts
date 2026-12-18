import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { environment } from "@vicinae/api";
import initSqlJs from "sql.js";
import { type BrowserDefinition, faviconDatabasePath } from "./browsers";
import { type DesktopIcon, toDesktopIcon, VECTOR_SIZE } from "./images";

const USER_AGENT =
	"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
const TIMEOUT_MS = 15_000;
const MAX_BYTES = 5_000_000;
/** Smaller icons than this from the web are skipped in favour of better sources. */
const MIN_WEB_ICON = 32;
/** Stop looking once an icon is at least this big. */
const GOOD_ICON = 192;

export const normalizeUrl = (input: string) => {
	const trimmed = input.trim();
	const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed)
		? trimmed
		: `https://${trimmed}`;
	const url = new URL(withScheme);
	if (url.protocol !== "https:" && url.protocol !== "http:")
		throw new Error("Only http and https URLs are supported");
	if (!url.hostname) throw new Error("The URL has no host name");
	return url.toString();
};

const fetchBytes = async (url: string) => {
	const response = await fetch(url, {
		headers: { "User-Agent": USER_AGENT },
		redirect: "follow",
		signal: AbortSignal.timeout(TIMEOUT_MS),
	});
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	const length = Number(response.headers.get("content-length") || 0);
	if (length > MAX_BYTES) throw new Error("Response too large");
	const data = Buffer.from(await response.arrayBuffer());
	if (data.length > MAX_BYTES) throw new Error("Response too large");
	return { finalUrl: response.url || url, data };
};

// ---------- HTML head parsing ----------

const decodeEntities = (s: string) =>
	s
		.replace(/&#x([0-9a-f]+);/gi, (_, h) =>
			String.fromCodePoint(Number.parseInt(h, 16)),
		)
		.replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
		.replace(/&quot;/g, '"')
		.replace(/&apos;|&#39;/g, "'")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&");

const parseAttributes = (tag: string) => {
	const attrs: Record<string, string> = {};
	for (const m of tag.matchAll(
		/([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g,
	)) {
		attrs[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
	}
	return attrs;
};

const parseHead = (html: string) => {
	const end = html.search(/<body[\s>]/i);
	const head = end > 0 ? html.slice(0, end) : html.slice(0, 500_000);
	const tags = (name: string) =>
		[...head.matchAll(new RegExp(`<${name}\\b([^>]*)>`, "gi"))].map((m) =>
			parseAttributes(m[1]),
		);
	const title = head.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
	const meta: Record<string, string> = {};
	for (const m of tags("meta")) {
		const key = (m.property || m.name || "").toLowerCase();
		if (key && !(key in meta)) meta[key] = m.content || "";
	}
	return {
		title: title ? decodeEntities(title) : "",
		links: tags("link"),
		meta,
		base: tags("base").find((b) => b.href)?.href,
	};
};

const sizeOf = (sizes: string | undefined) => {
	let best = 0;
	for (const s of (sizes || "").toLowerCase().split(/\s+/)) {
		if (s === "any") return VECTOR_SIZE;
		const m = s.match(/^(\d+)x(\d+)$/);
		if (m) best = Math.max(best, Number(m[1]));
	}
	return best;
};

const resolve = (href: string, base: string) => {
	try {
		return new URL(href, base).toString();
	} catch {
		return undefined;
	}
};

export type SiteInfo = {
	/** Suggested app name. */
	name: string;
	/** Icon URLs found on the page, best first. */
	iconUrls: string[];
};

const cleanName = (s: string | undefined) =>
	(s || "").replace(/\s+/g, " ").trim();

/** Read the page's name and icon candidates. Throws if the page can't be fetched. */
export const fetchSiteInfo = async (url: string): Promise<SiteInfo> => {
	const { finalUrl, data } = await fetchBytes(url);
	const page = parseHead(data.toString("utf8"));
	const base = page.base ? resolve(page.base, finalUrl) || finalUrl : finalUrl;

	let name = cleanName(
		page.meta["application-name"] || page.meta["og:site_name"] || page.title,
	);
	const candidates: { score: number; url: string }[] = [];
	const add = (score: number, href: string | undefined, against: string) => {
		const u = href && resolve(href, against);
		if (u) candidates.push({ score, url: u });
	};

	const manifestHref = page.links.find((l) =>
		(l.rel || "").toLowerCase().split(/\s+/).includes("manifest"),
	)?.href;
	const manifestUrl = manifestHref && resolve(manifestHref, base);
	if (manifestUrl) {
		try {
			const manifest = JSON.parse(
				(await fetchBytes(manifestUrl)).data.toString("utf8"),
			);
			name = cleanName(manifest.short_name || manifest.name) || name;
			for (const icon of Array.isArray(manifest.icons) ? manifest.icons : []) {
				if (typeof icon?.src !== "string") continue;
				// Prefer "any" icons: maskable ones have extra padding, monochrome ones lose their colours.
				const purposes = String(icon.purpose || "any").split(/\s+/);
				const penalty = purposes.includes("any") ? 0 : 5000;
				add(sizeOf(icon.sizes) - penalty + 2, icon.src, manifestUrl);
			}
		} catch {
			// A broken manifest shouldn't stop us using the page's own icons.
		}
	}

	for (const link of page.links) {
		const rel = (link.rel || "").toLowerCase().split(/\s+/);
		if (!link.href) continue;
		if (
			rel.includes("apple-touch-icon") ||
			rel.includes("apple-touch-icon-precomposed")
		) {
			add(Math.max(sizeOf(link.sizes), 180) + 1, link.href, base);
		} else if (rel.includes("icon")) {
			const svg =
				link.href.toLowerCase().split("?")[0].endsWith(".svg") ||
				link.type === "image/svg+xml";
			add(sizeOf(link.sizes) || (svg ? 512 : 32), link.href, base);
		}
	}
	add(16, "/favicon.ico", finalUrl);

	candidates.sort((a, b) => b.score - a.score);
	return {
		name: name || new URL(finalUrl).hostname,
		iconUrls: [...new Set(candidates.map((c) => c.url))],
	};
};

// ---------- Icons ----------

const iconFromDataUrl = (url: string) => {
	const m = url.match(/^data:[^,]*?(;base64)?,(.*)$/s);
	if (!m) return undefined;
	return toDesktopIcon(
		m[1]
			? Buffer.from(m[2], "base64")
			: Buffer.from(decodeURIComponent(m[2]), "utf8"),
	);
};

const downloadIcon = async (url: string): Promise<DesktopIcon | undefined> => {
	try {
		if (url.startsWith("data:")) return iconFromDataUrl(url);
		return toDesktopIcon((await fetchBytes(url)).data);
	} catch {
		return undefined;
	}
};

let sqlPromise: ReturnType<typeof initSqlJs> | undefined;
const sql = () => {
	sqlPromise ??= initSqlJs({
		locateFile: () => path.join(environment.assetsPath, "sql-wasm.wasm"),
	});
	return sqlPromise;
};

/**
 * Icons the browser has recorded for pages on this host, newest first.
 * The browser fetched these while the user was signed in, so they exist even
 * when the site blocks our own logged-out requests.
 */
const browserFavicons = async (
	browser: BrowserDefinition,
	profile: string,
	url: string,
) => {
	let file: Buffer;
	try {
		file = await fsp.readFile(faviconDatabasePath(browser, profile));
	} catch {
		return { urls: [] as string[], bitmaps: [] as Buffer[] };
	}
	const db = new (await sql()).Database(new Uint8Array(file));
	try {
		const host = new URL(url).hostname;
		const rows: {
			url: string;
			width: number;
			data: Uint8Array;
			updated: number;
		}[] = [];
		const statement = db.prepare(
			`SELECT f.url, b.width, b.image_data, b.last_updated FROM icon_mapping m
			 JOIN favicons f ON f.id = m.icon_id
			 JOIN favicon_bitmaps b ON b.icon_id = f.id
			 WHERE substr(m.page_url, 1, length(:a)) = :a OR substr(m.page_url, 1, length(:b)) = :b`,
		);
		statement.bind({ ":a": `https://${host}/`, ":b": `http://${host}/` });
		while (statement.step()) {
			const [iconUrl, width, data, updated] = statement.get();
			if (data instanceof Uint8Array) {
				rows.push({
					url: String(iconUrl),
					width: Number(width),
					data,
					updated: Number(updated),
				});
			}
		}
		statement.free();
		const newest = [...rows].sort((a, b) => b.updated - a.updated);
		const largest = [...rows].sort(
			(a, b) => b.width - a.width || b.updated - a.updated,
		);
		return {
			urls: [...new Set(newest.map((r) => r.url))],
			bitmaps: largest.map((r) => Buffer.from(r.data)),
		};
	} catch {
		// Unexpected schema: behave as if the browser has nothing cached.
		return { urls: [], bitmaps: [] };
	} finally {
		db.close();
	}
};

export type IconSource = "website" | "browser";

/**
 * Find the best icon for a web app: first from the website, then from icons
 * the browser has cached for it.
 */
export const findIcon = async (options: {
	url: string;
	browser: BrowserDefinition;
	profile: string;
	/** Icon URLs from an earlier fetchSiteInfo call, to avoid fetching the page twice. */
	iconUrls?: string[];
}): Promise<{ icon: DesktopIcon; source: IconSource } | undefined> => {
	let iconUrls = options.iconUrls;
	if (!iconUrls) {
		try {
			iconUrls = (await fetchSiteInfo(options.url)).iconUrls;
		} catch {
			iconUrls = [];
		}
	}
	const cached = await browserFavicons(
		options.browser,
		options.profile,
		options.url,
	);

	// Listed sizes are often missing or wrong, so download candidates and keep
	// the largest, stopping early once one is big enough to look sharp.
	let best: { icon: DesktopIcon; source: IconSource } | undefined;
	const consider = (icon: DesktopIcon | undefined, source: IconSource) => {
		if (icon && (!best || icon.size > best.icon.size)) best = { icon, source };
	};
	for (const url of [
		...iconUrls,
		...cached.urls.filter((u) => !iconUrls.includes(u)),
	]) {
		consider(
			await downloadIcon(url),
			iconUrls.includes(url) ? "website" : "browser",
		);
		if (best && best.icon.size >= GOOD_ICON) return best;
	}
	// The browser's saved bitmaps are small, so they only win if nothing else is usable.
	if (!best || best.icon.size < MIN_WEB_ICON) {
		for (const bitmap of cached.bitmaps)
			consider(toDesktopIcon(bitmap), "browser");
	}
	return best;
};
