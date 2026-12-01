import { useCallback, useEffect, useRef, useState } from "react";
import { lookupDns } from "./api";
import { readCache, writeCache } from "./cache";
import { CACHE_PREFIX, CACHE_TTL_MS, DEBOUNCE_MS } from "./constants";
import type { DnsResult } from "./types";
import { toMessage } from "./utils";

export interface DnsLookupState {
  result: DnsResult | undefined;
  isLoading: boolean;
  error: string | undefined;
  /** Resolves again, bypassing the cache. */
  reload: () => void;
}

function cacheKey(domain: string): string {
  return `${CACHE_PREFIX}:${domain.toLowerCase()}`;
}

export function useDnsLookup(query: string): DnsLookupState {
  const [result, setResult] = useState<DnsResult | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [reloadTick, setReloadTick] = useState(0);
  const requestId = useRef(0);
  const forceNext = useRef(false);

  useEffect(() => {
    const trimmed = query.trim();
    const request = ++requestId.current;
    const force = forceNext.current;
    forceNext.current = false;

    if (!trimmed) {
      setResult(undefined);
      setError(undefined);
      setIsLoading(false);

      return;
    }

    setIsLoading(true);
    setError(undefined);
    setResult(undefined);

    const timer = setTimeout(async () => {
      const key = cacheKey(trimmed);

      try {
        const cached = force
          ? undefined
          : await readCache<DnsResult>(key, CACHE_TTL_MS);
        const data = cached ?? (await lookupDns(trimmed));

        if (request !== requestId.current) return;

        setResult(data);

        // Partial results (some record types failed) are never cached, so the
        // next lookup retries them instead of serving the failure.
        if (!cached && data.errors.length === 0) {
          await writeCache(key, data);
        }
      } catch (lookupError) {
        if (request !== requestId.current) return;

        setResult(undefined);
        setError(toMessage(lookupError));
      } finally {
        if (request === requestId.current) setIsLoading(false);
      }
    }, DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [query, reloadTick]);

  const reload = useCallback(() => {
    forceNext.current = true;
    setReloadTick((tick) => tick + 1);
  }, []);

  return { result, isLoading, error, reload };
}
