import { isIP } from "node:net";
import {
  IPAPI_BASE_URL,
  IPV4_ENDPOINT,
  IPV6_ENDPOINT,
  IPWHO_BASE_URL,
  REQUEST_TIMEOUT_MS,
} from "./constants";
import type {
  IpApiCoResponse,
  IpFamily,
  IpInfo,
  IpWhoResponse,
  OwnAddress,
} from "./types";

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json, text/plain" },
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

async function fetchText(url: string): Promise<string> {
  const response = await fetchWithTimeout(url);

  return (await response.text()).trim();
}

function normalizeAsn(asn: number | string | undefined): string | undefined {
  if (asn === undefined || asn === "") return undefined;

  const value = String(asn).toUpperCase();

  return value.startsWith("AS") ? value : `AS${value}`;
}

/**
 * Normalizes the several offset shapes providers use (`-08:00`, `+1100`,
 * `-28800`) into a single `+HH:MM` / `-HH:MM` form.
 */
function normalizeUtcOffset(
  offset: string | number | undefined,
): string | undefined {
  if (offset === undefined) return undefined;

  if (typeof offset === "number") {
    const totalMinutes = Math.trunc(offset / 60);
    const sign = totalMinutes < 0 ? "-" : "+";
    const absolute = Math.abs(totalMinutes);
    const hours = String(Math.trunc(absolute / 60)).padStart(2, "0");
    const minutes = String(absolute % 60).padStart(2, "0");

    return `${sign}${hours}:${minutes}`;
  }

  const match = /^([+-])(\d{2}):?(\d{2})$/.exec(offset.trim());

  if (!match) return offset.trim() || undefined;

  return `${match[1]}${match[2]}:${match[3]}`;
}

function fromIpWho(
  data: IpWhoResponse,
  fallbackIp: string,
  family: IpFamily,
): IpInfo {
  if (data.success === false) {
    throw new Error(data.message ?? "ipwho.is rejected the lookup");
  }

  return {
    ip: data.ip ?? fallbackIp,
    family,
    country: data.country,
    countryCode: data.country_code,
    region: data.region,
    city: data.city,
    postal: data.postal,
    latitude: data.latitude,
    longitude: data.longitude,
    isp: data.connection?.isp ?? data.connection?.org,
    org: data.connection?.org,
    asn: normalizeAsn(data.connection?.asn),
    timezone: data.timezone?.id,
    timezoneAbbr: data.timezone?.abbr,
    utcOffset: normalizeUtcOffset(data.timezone?.utc),
  };
}

function fromIpApiCo(
  data: IpApiCoResponse,
  fallbackIp: string,
  family: IpFamily,
): IpInfo {
  if (data.error) {
    throw new Error(data.reason ?? "ipapi.co rejected the lookup");
  }

  return {
    ip: data.ip ?? fallbackIp,
    family,
    country: data.country_name,
    countryCode: data.country_code,
    region: data.region,
    city: data.city,
    postal: data.postal,
    latitude: data.latitude,
    longitude: data.longitude,
    isp: data.org,
    org: data.org,
    asn: normalizeAsn(data.asn),
    timezone: data.timezone,
    utcOffset: normalizeUtcOffset(data.utc_offset),
  };
}

/**
 * Geolocates an IP address with ipwho.is, falling back to ipapi.co when the
 * first provider fails or rate limits the request.
 */
export async function lookupIp(ip: string, family: IpFamily): Promise<IpInfo> {
  const target = encodeURIComponent(ip);

  try {
    const data = await fetchJson<IpWhoResponse>(`${IPWHO_BASE_URL}/${target}`);

    return fromIpWho(data, ip, family);
  } catch (primaryError) {
    try {
      const data = await fetchJson<IpApiCoResponse>(
        `${IPAPI_BASE_URL}/${target}/json/`,
      );

      return fromIpApiCo(data, ip, family);
    } catch {
      throw primaryError instanceof Error
        ? primaryError
        : new Error("Could not geolocate the IP address");
    }
  }
}

/**
 * Resolves the machine's own public address for each family. The endpoints use
 * family-specific DNS records, so they cannot silently fall back to the other
 * stack and report the same address twice.
 */
export async function detectOwnAddresses(): Promise<OwnAddress[]> {
  const endpoints: Array<{ family: IpFamily; url: string }> = [
    { family: 4, url: IPV4_ENDPOINT },
    { family: 6, url: IPV6_ENDPOINT },
  ];

  const results = await Promise.allSettled(
    endpoints.map((endpoint) => fetchText(endpoint.url)),
  );

  const addresses: OwnAddress[] = [];

  results.forEach((result, index) => {
    const endpoint = endpoints[index];

    if (!endpoint || result.status !== "fulfilled") return;

    const ip = result.value;

    if (isIP(ip) === endpoint.family) {
      addresses.push({ ip, family: endpoint.family });
    }
  });

  if (addresses.length === 0) {
    throw new Error("Could not detect any public IP address");
  }

  return addresses;
}
