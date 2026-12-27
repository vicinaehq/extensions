// Private trackers put your key in the address, so only the host is ever shown.
export function trackerName(url: string): string {
  if (url.startsWith("**")) return url.replace(/\*|\[|\]/g, "").trim();
  try {
    return new URL(url).host || "Unknown";
  } catch {
    return "Unknown";
  }
}
