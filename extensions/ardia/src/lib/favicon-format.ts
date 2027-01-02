/** Pure helpers for local Ardia favicon lookup (no runtime imports). */

export type FaviconRequest = { url: string; profile?: string | null };

/** Site host used to share one favicon across all pages of the same site. */
export function faviconHost(url: string): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return undefined;
    return parsed.host.toLowerCase();
  } catch {
    return undefined;
  }
}

/** Cache/lookup key: profile + site host. */
export function faviconKey(url: string, profile?: string | null): string {
  return `${profile || "default"}|${faviconHost(url) ?? url}`;
}

/** Only http(s) pages have meaningful favicons. */
export function isFetchableFaviconUrl(url: string): boolean {
  return faviconHost(url) !== undefined;
}

/** Ardia refuses favicon lookups for profiles that are not loaded in a window. */
export function isProfileUnavailableError(message: string): boolean {
  return /hasn't loaded yet/i.test(message);
}

const MAX_DATA_LENGTH = 1_000_000;

/** Convert a `favicons.get` reply into a safe image data URI. */
export function faviconDataUri(
  mime: string | null | undefined,
  data: string | null | undefined,
): string | undefined {
  if (!data || data.length > MAX_DATA_LENGTH) return undefined;
  const safeMime =
    typeof mime === "string" && /^image\/[a-z0-9.+-]+$/i.test(mime)
      ? mime.toLowerCase()
      : "image/png";
  return `data:${safeMime};base64,${data}`;
}

/** Build an image data URI for a favicon reply, or undefined when absent. */
export function faviconUriFromReply(
  reply:
    | {
        found?: boolean;
        mime?: string | null;
        data?: string | null;
      }
    | null
    | undefined,
): string | undefined {
  if (!reply?.found) return undefined;
  return faviconDataUri(reply.mime, reply.data);
}
