import { useCallback, useEffect, useRef, useState } from "react";
import { detectOwnLocation, fetchWeather, geocodeCity } from "./api";
import { readCache, writeCache } from "./cache";
import {
  DEBOUNCE_MS,
  LOCATION_CACHE_KEY,
  LOCATION_CACHE_TTL_MS,
  WEATHER_CACHE_PREFIX,
  WEATHER_CACHE_TTL_MS,
} from "./constants";
import type { GeoLocation, OwnLocation, Place, WeatherResponse } from "./types";
import { toMessage } from "./utils";

export interface OwnLocationState {
  location: OwnLocation | undefined;
  isLoading: boolean;
  error: string | undefined;
}

export interface GeocodeState {
  results: GeoLocation[];
  isLoading: boolean;
  error: string | undefined;
}

export interface ForecastEntry {
  weather?: WeatherResponse | undefined;
  error?: string | undefined;
}

export interface ForecastsState {
  forecasts: Record<string, ForecastEntry>;
  isLoading: boolean;
  /** Fetches fresh data, bypassing the cache. */
  reload: () => void;
}

export function useOwnLocation(): OwnLocationState {
  const [location, setLocation] = useState<OwnLocation | undefined>(undefined);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;

    const load = async () => {
      try {
        const cached = await readCache<OwnLocation>(
          LOCATION_CACHE_KEY,
          LOCATION_CACHE_TTL_MS,
        );
        const detected = cached ?? (await detectOwnLocation());

        if (cancelled) return;

        setLocation(detected);

        if (!cached) await writeCache(LOCATION_CACHE_KEY, detected);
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
  }, []);

  return { location, isLoading, error };
}

/**
 * Debounced city search. Empty query returns no results so the caller can fall
 * back to the "your location" view.
 */
export function useGeocode(query: string): GeocodeState {
  const [results, setResults] = useState<GeoLocation[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const requestId = useRef(0);

  useEffect(() => {
    const trimmed = query.trim();
    const request = ++requestId.current;

    if (!trimmed) {
      setResults([]);
      setError(undefined);
      setIsLoading(false);

      return;
    }

    setIsLoading(true);
    setError(undefined);

    const timer = setTimeout(async () => {
      try {
        const found = await geocodeCity(trimmed);

        if (request !== requestId.current) return;

        setResults(found);
      } catch (lookupError) {
        if (request !== requestId.current) return;

        setResults([]);
        setError(toMessage(lookupError));
      } finally {
        if (request === requestId.current) setIsLoading(false);
      }
    }, DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [query]);

  return { results, isLoading, error };
}

/** Cache key by coordinates, so a moved "own" location never reuses old data. */
function weatherCacheKey(place: Place): string {
  return `${WEATHER_CACHE_PREFIX}:${place.latitude.toFixed(3)},${place.longitude.toFixed(3)}`;
}

async function loadForecast(
  place: Place,
  force: boolean,
): Promise<ForecastEntry> {
  const key = weatherCacheKey(place);

  if (!force) {
    const cached = await readCache<WeatherResponse>(key, WEATHER_CACHE_TTL_MS);

    if (cached) return { weather: cached };
  }

  try {
    const weather = await fetchWeather(place.latitude, place.longitude);

    await writeCache(key, weather);

    return { weather };
  } catch (error) {
    return { error: toMessage(error) };
  }
}

/** Loads the forecast of every listed place, served from cache when fresh. */
export function useForecasts(places: Place[]): ForecastsState {
  const [forecasts, setForecasts] = useState<Record<string, ForecastEntry>>({});
  const [isLoading, setIsLoading] = useState(false);
  const [reloadTick, setReloadTick] = useState(0);
  const forceNext = useRef(false);

  useEffect(() => {
    const force = forceNext.current;
    forceNext.current = false;

    if (places.length === 0) {
      setForecasts({});
      setIsLoading(false);

      return;
    }

    let cancelled = false;

    const load = async () => {
      setIsLoading(true);

      const entries = await Promise.all(
        places.map(
          async (place) =>
            [place.id, await loadForecast(place, force)] as const,
        ),
      );

      if (cancelled) return;

      setForecasts(Object.fromEntries(entries));
      setIsLoading(false);
    };

    void load();

    return () => {
      cancelled = true;
    };
  }, [places, reloadTick]);

  const reload = useCallback(() => {
    forceNext.current = true;
    setReloadTick((tick) => tick + 1);
  }, []);

  return { forecasts, isLoading, reload };
}
