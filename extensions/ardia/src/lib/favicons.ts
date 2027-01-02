import { environment } from "@vicinae/api";
import { join } from "node:path";
import { call } from "./ardia";
import {
  faviconKey,
  faviconUriFromReply,
  isFetchableFaviconUrl,
  isProfileUnavailableError,
} from "./favicon-format";
import { FaviconDiskCache, NEGATIVE_TTL_MS, POSITIVE_TTL_MS } from "./favicon-cache";
import { debugLog } from "./log";
import { redactMessage } from "./log-format";

const MEMORY_LIMIT = 800;
const FETCH_TIMEOUT = 20_000;
const PROFILE_UNAVAILABLE_TTL_MS = 60 * 60 * 1000;

/** In-memory LRU-ish cache shared by all lists in this worker. */
const memory = new Map<string, string | null>();
/** Profiles Ardia reported as not loaded during this worker's lifetime. */
const unavailableProfiles = new Set<string>();
let diskCache: FaviconDiskCache | null | undefined;

function disk(): FaviconDiskCache | null {
  if (diskCache !== undefined) return diskCache;
  try {
    diskCache = new FaviconDiskCache(join(environment.supportPath, "favicon-cache"));
  } catch (e) {
    debugLog("favicons", "cache-unavailable", {
      message: redactMessage(e instanceof Error ? e.message : String(e)),
    });
    diskCache = null;
  }
  return diskCache;
}

function remember(key: string, value: string | null): void {
  memory.delete(key);
  memory.set(key, value);
  if (memory.size > MEMORY_LIMIT) {
    const oldest = memory.keys().next().value;
    if (oldest) memory.delete(oldest);
  }
}

function storeOnDisk(key: string, value: string | null, ttlMs: number): void {
  try {
    disk()?.set(key, value, ttlMs);
  } catch (e) {
    debugLog("favicons", "cache-error", {
      message: redactMessage(e instanceof Error ? e.message : String(e)),
    });
  }
}

/**
 * Cache lookup: a data URI, `null` for a known-missing favicon, or `undefined` when not
 * cached yet. Synchronous so lists can render cached icons on first paint.
 */
export function cachedFavicon(url: string, profile?: string | null): string | null | undefined {
  if (!isFetchableFaviconUrl(url)) return null;
  const key = faviconKey(url, profile);
  if (memory.has(key)) return memory.get(key);
  const value = disk()?.get(key);
  if (value === undefined) return undefined;
  remember(key, value);
  return value;
}

/**
 * Fetch one site's favicon from Ardia's local cache/icon DB (`favicons.get`).
 * Returns a `data:` URI or null when not found; throws only on CLI/transport failure.
 * No network request is made by the extension.
 */
export async function fetchFavicon(url: string, profile?: string | null): Promise<string | null> {
  if (!isFetchableFaviconUrl(url)) return null;
  const key = faviconKey(url, profile);
  const existing = cachedFavicon(url, profile);
  if (existing !== undefined) return existing;

  const profileKey = profile || "default";
  if (unavailableProfiles.has(profileKey)) {
    remember(key, null);
    storeOnDisk(key, null, PROFILE_UNAVAILABLE_TTL_MS);
    return null;
  }

  const params: Record<string, unknown> = { url };
  if (profile) params.profile = profile;

  let reply: { found?: boolean; mime?: string | null; data?: string | null } | null;
  try {
    reply = await call<{
      found?: boolean;
      mime?: string | null;
      data?: string | null;
    }>("favicons.get", params, { timeout: FETCH_TIMEOUT });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (!isProfileUnavailableError(message)) throw e;
    unavailableProfiles.add(profileKey);
    debugLog("favicons", "profile-unavailable");
    remember(key, null);
    storeOnDisk(key, null, PROFILE_UNAVAILABLE_TTL_MS);
    return null;
  }

  const uri = faviconUriFromReply(reply);
  if (!uri) {
    remember(key, null);
    storeOnDisk(key, null, NEGATIVE_TTL_MS);
    return null;
  }

  remember(key, uri);
  storeOnDisk(key, uri, POSITIVE_TTL_MS);
  return uri;
}
