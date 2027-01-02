import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export const POSITIVE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const NEGATIVE_TTL_MS = 24 * 60 * 60 * 1000;

type CacheEntry = {
  version?: number;
  expiresAt?: number;
  value?: string | null;
};

/**
 * Tiny file-per-entry cache for favicon data URIs.
 *
 * Vicinae's `Cache` rewrites its whole index on every `get`, which turns a
 * warm open of a large tab list into tens of megabytes of synchronous writes.
 * This store reads/writes only the requested entry, keyed by an MD5 hash so
 * URLs never appear in cache filenames. Expired or unreadable entries are
 * treated as misses and overwritten on the next fetch.
 */
export class FaviconDiskCache {
  private directoryReady = false;

  constructor(
    private readonly directory: string,
    private readonly now: () => number = Date.now,
  ) {}

  private entryPath(key: string): string {
    return join(this.directory, `${createHash("md5").update(key).digest("hex")}.json`);
  }

  get(key: string): string | null | undefined {
    try {
      const parsed = JSON.parse(readFileSync(this.entryPath(key), "utf8")) as CacheEntry;
      if (typeof parsed?.expiresAt !== "number" || parsed.expiresAt <= this.now()) {
        return undefined;
      }
      if (parsed.value === null) return null;
      return typeof parsed.value === "string" ? parsed.value : undefined;
    } catch {
      return undefined;
    }
  }

  set(key: string, value: string | null, ttlMs: number): void {
    if (!this.directoryReady) {
      mkdirSync(this.directory, { recursive: true });
      this.directoryReady = true;
    }
    const entry: CacheEntry = { version: 1, expiresAt: this.now() + ttlMs, value };
    writeFileSync(this.entryPath(key), JSON.stringify(entry));
  }
}
