import { useCallback, useEffect, useRef, useState } from "react";
import { detectOwnAddresses, lookupIp } from "./api";
import { readCache, writeCache } from "./cache";
import { CACHE_TTL_MS, DEBOUNCE_MS, GEO_CACHE_PREFIX } from "./constants";
import type { IpFamily, IpInfo } from "./types";
import { isPrivateIp, parseIp, toMessage } from "./utils";

export interface OwnAddressesState {
  items: IpInfo[];
  isLoading: boolean;
  error: string | undefined;
  /** Detects again and refreshes geolocation, bypassing the cache. */
  reload: () => void;
}

export interface IpLookupState {
  result: IpInfo | undefined;
  isLoading: boolean;
  error: string | undefined;
  /** Looks up again, bypassing the cache. */
  reload: () => void;
}

/**
 * Geolocates an IP, serving it from the cache when fresh. Only complete results
 * are cached, so a partial answer from a rate-limited provider is retried.
 */
async function geolocate(
  ip: string,
  family: IpFamily,
  force: boolean,
): Promise<IpInfo> {
  const key = `${GEO_CACHE_PREFIX}:${ip}`;

  if (!force) {
    const cached = await readCache<IpInfo>(key, CACHE_TTL_MS);

    if (cached) return cached;
  }

  const info = await lookupIp(ip, family);

  if (info.country) await writeCache(key, info);

  return info;
}

/**
 * Detects the machine's public IPv4 and IPv6 addresses and geolocates both.
 * The addresses themselves are always fetched fresh, so toggling a VPN shows
 * up immediately; only the geolocation of each address is cached.
 */
export function useOwnAddresses(): OwnAddressesState {
  const [items, setItems] = useState<IpInfo[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);
  const [reloadTick, setReloadTick] = useState(0);
  const forceNext = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const force = forceNext.current;
    forceNext.current = false;

    const load = async () => {
      setIsLoading(true);
      setError(undefined);

      try {
        const addresses = await detectOwnAddresses();
        const infos = await Promise.all(
          addresses.map(({ ip, family }) =>
            geolocate(ip, family, force).catch((): IpInfo => ({ ip, family })),
          ),
        );

        if (!cancelled) setItems(infos);
      } catch (loadError) {
        if (!cancelled) setError(toMessage(loadError));
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [reloadTick]);

  const reload = useCallback(() => {
    forceNext.current = true;
    setReloadTick((tick) => tick + 1);
  }, []);

  return { items, isLoading, error, reload };
}

/**
 * Looks up an IP typed in the search bar. Empty input means "no lookup" and
 * leaves the own-address view in charge.
 */
export function useIpLookup(query: string): IpLookupState {
  const [result, setResult] = useState<IpInfo | undefined>(undefined);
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

    const parsed = parseIp(trimmed);

    if (!parsed) {
      setResult(undefined);
      setError("Type a valid IPv4 or IPv6 address.");
      setIsLoading(false);

      return;
    }

    if (isPrivateIp(parsed.ip)) {
      setResult(undefined);
      setError(
        `${parsed.ip} is a private or reserved address: it has no public geolocation.`,
      );
      setIsLoading(false);

      return;
    }

    setIsLoading(true);
    setError(undefined);
    setResult(undefined);

    const timer = setTimeout(async () => {
      try {
        const info = await geolocate(parsed.ip, parsed.family, force);

        if (request !== requestId.current) return;

        setResult(info);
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
