export const SEARCH_URLS: Record<string, string> = {
  google: "https://www.google.com/search?q=",
  duckduckgo: "https://duckduckgo.com/?q=",
  bing: "https://www.bing.com/search?q=",
  brave: "https://search.brave.com/search?q=",
  ecosia: "https://www.ecosia.org/search?q=",
};

export function isLikelyUrl(input: string): boolean {
  const s = input.trim();
  if (!s) return false;
  if (/\s/.test(s)) return false;
  if (/^\S+:\/\//.test(s) || /^localhost(:\d+)?([/?#].*)?$/.test(s)) return true;
  return /^[\w-]+(\.[\w-]+)+(:\d+)?([/?#].*)?$/.test(s);
}

/** A URL as typed (adding https:// if needed), or a web search for anything else. Pure. */
export function toUrl(input: string, engine = "google"): string {
  const s = input.trim();
  if (!isLikelyUrl(s)) {
    const base = SEARCH_URLS[engine] ?? SEARCH_URLS.google;
    return `${base}${encodeURIComponent(s)}`;
  }
  return /^\S+:\/\//.test(s) ? s : `https://${s}`;
}

export function host(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}
