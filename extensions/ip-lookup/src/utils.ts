import { isIP } from "node:net";
import { FLAG_BASE_URL } from "./constants";
import type { IpInfo, ParsedIp } from "./types";

export function parseIp(input: string): ParsedIp | null {
  const ip = input.trim();
  const family = isIP(ip);

  if (family === 4 || family === 6) {
    return { ip, family };
  }

  return null;
}

/**
 * Addresses that cannot be geolocated: loopback, RFC1918, link-local, CGNAT,
 * multicast and IPv6 unique-local ranges.
 */
export function isPrivateIp(ip: string): boolean {
  const family = isIP(ip);

  if (family === 4) {
    const octets = ip.split(".").map(Number);
    const a = octets[0] ?? -1;
    const b = octets[1] ?? -1;

    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;

    return false;
  }

  if (family === 6) {
    const value = ip.toLowerCase();

    if (value === "::" || value === "::1") return true;
    if (/^f[cd]/.test(value)) return true;
    if (/^fe[89ab]/.test(value)) return true;

    return false;
  }

  return false;
}

export function countryFlagEmoji(countryCode: string | undefined): string {
  if (!countryCode || countryCode.length !== 2) return "";

  const base = 0x1f1e6;

  return String.fromCodePoint(
    ...countryCode
      .toUpperCase()
      .split("")
      .map((char) => base + char.charCodeAt(0) - 65),
  );
}

export function countryFlagUrl(
  countryCode: string | undefined,
): string | undefined {
  if (!countryCode || countryCode.length !== 2) return undefined;

  return `${FLAG_BASE_URL}/${countryCode.toLowerCase()}.png`;
}

export function formatCountry(info: IpInfo): string | undefined {
  if (!info.country) return undefined;

  const emoji = countryFlagEmoji(info.countryCode);

  return emoji ? `${info.country} ${emoji}` : info.country;
}

export function formatLocation(info: IpInfo): string | undefined {
  const parts = [info.city, info.region, info.country].filter(Boolean);

  return parts.length > 0 ? parts.join(", ") : undefined;
}

export function formatTimezone(info: IpInfo): string | undefined {
  if (!info.timezone) return undefined;

  // Some providers put the numeric offset in the abbreviation field, so only
  // keep it when it actually looks like a timezone name.
  const abbreviation = info.timezoneAbbr
    ? /^[+-]?\d{2}(:?\d{2})?$/.test(info.timezoneAbbr)
      ? undefined
      : info.timezoneAbbr
    : undefined;

  const offset = info.utcOffset ? `UTC${info.utcOffset}` : undefined;
  const details = [abbreviation, offset].filter(Boolean).join(", ");

  return details ? `${info.timezone} (${details})` : info.timezone;
}

export function formatCoordinates(info: IpInfo): string | undefined {
  if (info.latitude === undefined || info.longitude === undefined) {
    return undefined;
  }

  return `${info.latitude}, ${info.longitude}`;
}

export function mapUrl(info: IpInfo): string | undefined {
  if (info.latitude === undefined || info.longitude === undefined) {
    return undefined;
  }

  const { latitude, longitude } = info;

  return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=12/${latitude}/${longitude}`;
}

export function formatReport(info: IpInfo): string {
  const rows: Array<[string, string | undefined]> = [
    ["Address", info.ip],
    ["Family", `IPv${info.family}`],
    ["ISP", info.isp],
    ["Organization", info.org !== info.isp ? info.org : undefined],
    ["ASN", info.asn],
    ["Country", formatCountry(info)],
    ["Region", info.region],
    ["City", info.city],
    ["Postal code", info.postal],
    ["Timezone", formatTimezone(info)],
    ["Coordinates", formatCoordinates(info)],
  ];

  const lines = rows
    .filter((row): row is [string, string] => Boolean(row[1]))
    .map(([title, value]) => `- **${title}**: ${value}`);

  return [`# ${info.ip}`, "", ...lines].join("\n");
}

export function toMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unexpected error";
}
