import { Cache } from "@vicinae/api";

const cache = new Cache({ namespace: "linku" });
type CacheEntry<T> = { savedAt: number; data: T };

const TTL_MS = 14 * 24 * 60 * 60 * 1000;

export async function fetchCache<T>(url: string): Promise<T> {
	let entry: CacheEntry<T> | undefined;
	const raw = cache.get(url);
	if (raw) {
		try {
			entry = JSON.parse(raw) as CacheEntry<T>;
		} catch {}
	}
	if (entry && Date.now() - entry.savedAt < TTL_MS) return entry.data;

	try {
		const res = await fetch(url);
		if (!res.ok) throw new Error(`http ${res.status}`);
		const data = (await res.json()) as T;
		cache.set(url, JSON.stringify({ savedAt: Date.now(), data }));
		return data;
	} catch (error) {
		if (entry) return entry.data;
		throw error;
	}
}

const imgCache = new Cache({ namespace: "linku-images" });

export async function fetchImageDataUri(url: string): Promise<string> {
	const cached = imgCache.get(url);
	if (cached) return cached;

	const res = await fetch(url);
	if (!res.ok) throw new Error(`image http ${res.status}`);

	const contentType = res.headers.get("content-type") ?? "image/png";
	const bytes = new Uint8Array(await res.arrayBuffer());
	const base64 = Buffer.from(bytes).toString("base64");
	const dataUri = `data:${contentType};base64,${base64}`;

	imgCache.set(url, dataUri);
	return dataUri;
}
