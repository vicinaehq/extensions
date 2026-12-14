export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
  favicon?: string;
}

export function instanceEndpoint(instance: string, path: string): URL {
  let base: URL;
  try {
    base = new URL(instance.trim());
  } catch {
    throw new Error("Set a valid Instance URL in extension preferences, including http:// or https://.");
  }
  if (!["http:", "https:"].includes(base.protocol) || base.username || base.password) {
    throw new Error("Instance URL must use HTTP or HTTPS and must not contain credentials.");
  }
  base.search = "";
  base.hash = "";
  base.pathname = `${base.pathname.replace(/\/+$/, "")}/${path}`;
  return base;
}

export function browserSearchUrl(instance: string, query: string): string {
  const url = instanceEndpoint(instance, "search");
  url.searchParams.set("q", query);
  return url.toString();
}

export function resolveFavicon(instance: string, value: unknown): string | undefined {
  if (typeof value !== "string" || !value.trim()) return undefined;
  try {
    const base = instanceEndpoint(instance, "");
    const url = new URL(value, base);
    // Only load images from the configured instance; never contact result sites directly.
    if (url.origin !== base.origin || url.username || url.password) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

export async function search(instance: string, query: string, apiKey: string | undefined, signal: AbortSignal): Promise<SearchResult[]> {
  const isCommand = query.trim().startsWith("!") || /\s!\S+$/.test(query.trim());
  const response = await fetch(instanceEndpoint(instance, isCommand ? "api/command" : "api/search"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(apiKey?.trim() ? { Authorization: `Bearer ${apiKey.trim()}` } : {}),
    },
    body: JSON.stringify({ query, type: "web", page: 1 }),
    signal,
    redirect: "error",
  });
  if (!response.ok) {
    if (isCommand && response.status === 404) throw new Error("Unknown Degoog command. Check that the plugin or engine shortcut is installed on your instance.");
    if (isCommand && response.status === 403) throw new Error("Command access denied. Check that the plugin or engine is enabled and your API key is valid.");
    if (response.status === 401 || response.status === 403) throw new Error("Access denied. Check the API Key in extension preferences.");
    if (response.status === 429) throw new Error("Instance rate limit reached. Wait before searching again.");
    throw new Error(`Degoog returned HTTP ${response.status}. Check your instance URL and server availability.`);
  }
  const data: unknown = await response.json();
  if (isCommand && data && typeof data === "object" && "type" in data && data.type === "command" && !("results" in data) && "html" in data && typeof data.html === "string") {
    return [{
      title: "title" in data && typeof data.title === "string" ? data.title : "Open Command in Degoog",
      url: browserSearchUrl(instance, query),
      snippet: "This command provides an interactive web panel rather than structured results. Open it in Degoog to view and interact with it.",
    }];
  }
  if (!data || typeof data !== "object" || !("results" in data) || !Array.isArray(data.results)) {
    throw new Error("Unexpected response. Check that the Instance URL points to a Degoog server.");
  }
  return data.results.flatMap((item: unknown) => {
    if (!item || typeof item !== "object" || !("url" in item) || typeof item.url !== "string") return [];
    try {
      if (!["http:", "https:"].includes(new URL(item.url).protocol)) return [];
    } catch { return []; }
    const favicon = resolveFavicon(instance, "favicon" in item ? item.favicon : undefined);
    return [{
      ...(favicon ? { favicon } : {}),
      url: item.url,
      title: "title" in item && typeof item.title === "string" ? item.title : item.url,
      snippet: "snippet" in item && typeof item.snippet === "string" ? item.snippet : "",
    }];
  });
}
