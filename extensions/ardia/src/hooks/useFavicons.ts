import { useCallback, useEffect, useState } from "react";
import { cachedFavicon, fetchFavicon } from "../lib/favicons";
import { faviconKey, isFetchableFaviconUrl, type FaviconRequest } from "../lib/favicon-format";
import { debugLog } from "../lib/log";
import { redactMessage } from "../lib/log-format";

export type { FaviconRequest };

const CONCURRENCY = 6;
const FLUSH_MS = 150;

/**
 * Resolve local favicon data URIs for a list of URLs, progressively and with disk caching.
 * Lookups are cached across commands; results never trigger network access.
 */
export function useFavicons(requests: FaviconRequest[]) {
  const signature = [
    ...new Set(requests.map((r) => (r?.url ? faviconKey(r.url, r.profile) : "")).filter(Boolean)),
  ].join("\n");
  const [icons, setIcons] = useState<Record<string, string>>({});

  useEffect(() => {
    let cancelled = false;
    const immediate: Record<string, string> = {};
    const pending = new Map<string, FaviconRequest>();
    const seen = new Set<string>();

    for (const req of requests) {
      if (!req?.url || !isFetchableFaviconUrl(req.url)) continue;
      const key = faviconKey(req.url, req.profile);
      if (seen.has(key)) continue;
      seen.add(key);
      const cached = cachedFavicon(req.url, req.profile);
      if (typeof cached === "string") immediate[key] = cached;
      else if (cached === undefined) pending.set(key, req);
    }

    if (Object.keys(immediate).length > 0) {
      setIcons((prev) => {
        let changed = false;
        for (const [key, value] of Object.entries(immediate)) {
          if (prev[key] !== value) {
            changed = true;
            break;
          }
        }
        return changed ? { ...prev, ...immediate } : prev;
      });
    }

    const queue = [...pending.entries()];
    if (queue.length === 0) return;

    debugLog("favicons", "queued", { count: queue.length });

    let next = 0;
    let flushTimer: ReturnType<typeof setTimeout> | undefined;
    let buffered: Record<string, string> = {};

    const flush = () => {
      flushTimer = undefined;
      if (cancelled || Object.keys(buffered).length === 0) return;
      const batch = buffered;
      buffered = {};
      setIcons((prev) => ({ ...prev, ...batch }));
    };

    const worker = async () => {
      while (!cancelled) {
        const item = queue[next++];
        if (!item) return;
        const [key, req] = item;
        try {
          const uri = await fetchFavicon(req.url, req.profile);
          if (cancelled) return;
          if (uri) {
            buffered[key] = uri;
            if (!flushTimer) flushTimer = setTimeout(flush, FLUSH_MS);
          }
        } catch (e) {
          // One unavailable icon must never stop the rest of the list.
          debugLog("favicons", "error", {
            message: redactMessage(e instanceof Error ? e.message : String(e)),
          });
        }
      }
    };

    const workers = Array.from({ length: Math.min(CONCURRENCY, queue.length) }, () => worker());
    void Promise.allSettled(workers);

    return () => {
      cancelled = true;
      if (flushTimer) clearTimeout(flushTimer);
    };
    // signature captures the request set; requests array identity changes every render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature]);

  return useCallback(
    (url: string | undefined | null, profile?: string | null): string | undefined =>
      url ? icons[faviconKey(url, profile)] : undefined,
    [icons],
  );
}
