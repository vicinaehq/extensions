import { LocalStorage } from "@vicinae/api";

interface CacheEntry<T> {
  savedAt: number;
  value: T;
}

/**
 * Reads a cached value, returning undefined when it is missing, malformed or
 * older than `ttlMs`.
 */
export async function readCache<T>(
  key: string,
  ttlMs: number,
): Promise<T | undefined> {
  try {
    const raw = await LocalStorage.getItem<string>(key);

    if (!raw) return undefined;

    const entry = JSON.parse(raw) as CacheEntry<T>;

    if (entry.value === undefined) return undefined;
    if (Date.now() - entry.savedAt > ttlMs) return undefined;

    return entry.value;
  } catch {
    return undefined;
  }
}

export async function writeCache<T>(key: string, value: T): Promise<void> {
  try {
    const entry: CacheEntry<T> = { savedAt: Date.now(), value };

    await LocalStorage.setItem(key, JSON.stringify(entry));
  } catch {
    // Caching is best effort, never block the UI on it.
  }
}
