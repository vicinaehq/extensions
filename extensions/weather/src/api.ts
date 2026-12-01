import {
  GEOCODE_BASE_URL,
  IPWHO_BASE_URL,
  REQUEST_TIMEOUT_MS,
  WEATHER_BASE_URL,
} from "./constants";
import type { GeoLocation, OwnLocation, WeatherResponse } from "./types";

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    return response;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetchWithTimeout(url);

  return (await response.json()) as T;
}

interface IpWhoResponse {
  success?: boolean;
  message?: string;
  latitude?: number;
  longitude?: number;
  city?: string;
  region?: string;
  country?: string;
  country_code?: string;
}

/**
 * Resolves the machine's own location from its public IP address. Only the
 * coordinates and city name are used; the IP itself is discarded.
 */
export async function detectOwnLocation(): Promise<OwnLocation> {
  const data = await fetchJson<IpWhoResponse>(IPWHO_BASE_URL);

  if (data.success === false) {
    throw new Error(data.message ?? "Could not detect your location");
  }

  if (data.latitude === undefined || data.longitude === undefined) {
    throw new Error("Could not detect your location");
  }

  return {
    latitude: data.latitude,
    longitude: data.longitude,
    city: data.city,
    region: data.region,
    country: data.country,
    countryCode: data.country_code,
  };
}

interface RawGeocodeResult {
  name: string;
  admin1?: string;
  country?: string;
  country_code?: string;
  latitude: number;
  longitude: number;
}

interface RawGeocodeResponse {
  results?: RawGeocodeResult[];
}

export async function geocodeCity(query: string): Promise<GeoLocation[]> {
  const target = encodeURIComponent(query.trim());
  const url = `${GEOCODE_BASE_URL}/search?name=${target}&count=6&language=en&format=json`;
  const data = await fetchJson<RawGeocodeResponse>(url);

  return (data.results ?? []).map((result) => ({
    name: result.name,
    admin1: result.admin1,
    country: result.country,
    countryCode: result.country_code,
    latitude: result.latitude,
    longitude: result.longitude,
  }));
}

interface RawCurrent {
  time: string;
  is_day?: number;
  temperature_2m: number;
  relative_humidity_2m: number;
  apparent_temperature: number;
  weather_code: number;
  wind_speed_10m: number;
  wind_direction_10m: number;
  uv_index?: number;
  precipitation?: number;
  cloud_cover?: number;
}

interface RawDaily {
  time: string[];
  weather_code: number[];
  temperature_2m_max: number[];
  temperature_2m_min: number[];
  precipitation_sum: number[];
}

interface RawWeatherResponse {
  latitude: number;
  longitude: number;
  timezone: string;
  current: RawCurrent;
  daily: RawDaily;
}

export async function fetchWeather(
  latitude: number,
  longitude: number,
): Promise<WeatherResponse> {
  const params = new URLSearchParams({
    latitude: String(latitude),
    longitude: String(longitude),
    current:
      "is_day,temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,wind_direction_10m,uv_index,precipitation,cloud_cover",
    daily:
      "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum",
    timezone: "auto",
    forecast_days: "7",
  });

  const raw = await fetchJson<RawWeatherResponse>(
    `${WEATHER_BASE_URL}/forecast?${params}`,
  );

  return {
    latitude: raw.latitude,
    longitude: raw.longitude,
    timezone: raw.timezone,
    current: {
      time: raw.current.time,
      isDay: raw.current.is_day !== 0,
      temperature2m: raw.current.temperature_2m,
      relativeHumidity2m: raw.current.relative_humidity_2m,
      apparentTemperature: raw.current.apparent_temperature,
      weatherCode: raw.current.weather_code,
      windSpeed10m: raw.current.wind_speed_10m,
      windDirection10m: raw.current.wind_direction_10m,
      uvIndex: raw.current.uv_index,
      precipitation: raw.current.precipitation,
      cloudCover: raw.current.cloud_cover,
    },
    daily: {
      time: raw.daily.time,
      weatherCode: raw.daily.weather_code,
      temperature2mMax: raw.daily.temperature_2m_max,
      temperature2mMin: raw.daily.temperature_2m_min,
      precipitationSum: raw.daily.precipitation_sum,
    },
  };
}
