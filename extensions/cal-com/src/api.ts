export type Account = {
  id: string;
  name: string;
  service: string;
  api: string;
  site: string;
  zone: string;
  second: string;
  username: string;
};
export type Profile = { username: string; timeZone: string; organizationId?: number; organization?: { id: number } };
export type EventType = {
  id: number;
  title: string;
  lengthInMinutes: number;
  slug: string;
  bookingUrl?: string;
  hidden?: boolean;
  teamId?: number;
  locations?: { type: string }[];
};
export type Booking = {
  uid: string;
  title: string;
  start: string;
  end: string;
  status: string;
  meetingUrl?: string;
  location?: string;
  attendees?: { name: string; email: string; timeZone: string }[];
};
export type Page<T> = { data: T; pagination?: { nextCursor?: string | null; hasMore: boolean } };
export type Query = Record<string, unknown>;
export type Request = { path: string; method?: "PATCH" | "POST" | "DELETE"; params?: Query; body?: Query };

export function https(value?: string) {
  if (!value) return;
  try {
    const u = new URL(value);
    if (u.protocol === "https:" && !u.username && !u.password) return u;
  } catch {
    return;
  }
}
export function endpoints(service: string, api: string, site: string) {
  if (service === "Global" || service === "EU") {
    const domain = service === "EU" ? "cal.eu" : "cal.com";
    return { api: `https://api.${domain}/v2`, site: `https://${domain}` };
  }
  const clean = (v: string) => {
    const u = https(v);
    if (!u || u.search || u.hash) throw Error("Use an HTTPS address without query parameters.");
    return u.href.replace(/\/+$/, "");
  };
  const base = clean(api);
  if (!base.endsWith("/v2")) throw Error("Enter the full API base ending in /v2.");
  return { api: base, site: clean(site) };
}
export function segment(id: unknown) {
  if ((typeof id !== "string" && typeof id !== "number") || !/^[-A-Za-z0-9_]+$/.test(String(id)))
    throw Error("Check the resource ID.");
  return String(id);
}
export function version(path: string) {
  if (path === "bookings") return "2026-05-01";
  if (path.startsWith("bookings/")) return "2026-02-25";
  if (path === "slots" || path.endsWith("/private-links")) return "2024-09-04";
  if (path.startsWith("event-types") || path.startsWith("me/ooo")) return "2024-06-14";
  if (path.startsWith("schedules")) return "2024-06-11";
  if (path.startsWith("teams") || path.startsWith("organizations")) return "2024-08-13";
}
export class Client {
  #key: string;
  constructor(
    readonly account: Account,
    key: string,
  ) {
    this.#key = key;
  }
  async page<T>({ path, method, body, params }: Request): Promise<Page<T>> {
    path.split("/").forEach(segment);
    const url = new URL(`${this.account.api}/${path}`);
    for (const [key, value] of Object.entries(params ?? {})) {
      for (const item of Array.isArray(value) ? value : [value])
        if (item != null) url.searchParams.append(key, String(item));
    }
    const headers: Record<string, string> = { Authorization: `Bearer ${this.#key}` };
    const v = method && path === "bookings" ? "2026-02-25" : version(path);
    if (v) headers["cal-api-version"] = v;
    if (body) headers["Content-Type"] = "application/json";
    let response: Response;
    try {
      response = await fetch(url, {
        headers,
        method,
        body: body ? JSON.stringify(body) : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
    } catch {
      throw Error(
        method
          ? "No response. Check Cal.com before trying again."
          : "Cannot reach Cal.com. Check the connection and API address.",
      );
    }
    if (response.status === 401) throw Error("Key rejected or expired. Edit this account in Accounts.");
    if (response.status === 403) throw Error("This account does not have permission for that action.");
    if (response.status === 429) throw Error("Cal.com rate limit reached. Try again in a minute.");
    if (!response.ok) throw Error(`Cal.com returned ${response.status}. Check the details and API version.`);
    if (response.status === 204) return { data: undefined as T };
    const result = (await response.json().catch(() => null)) as (Page<T> & { status: string }) | null;
    if (!result || result.status === "error" || (!method && result.data == null))
      throw Error("Unexpected response. Check the Cal.com v2 API address.");
    return result;
  }
  async get<T>(path: string, params?: Query) {
    return (await this.page<T>({ path, params })).data;
  }
  async change<T = unknown>(path: string, method: NonNullable<Request["method"]>, body?: Query) {
    return (await this.page<T>({ path, method, body })).data;
  }
}
export function link(a: Account, e: EventType) {
  const u = https(e.bookingUrl);
  if (u && (a.service !== "Self-hosted" || u.origin === new URL(a.site).origin)) return u.href;
  if (e.teamId) throw Error("No team booking address returned. Check the event in Cal.com.");
  return `${a.site}/${encodeURIComponent(a.username)}/${encodeURIComponent(e.slug)}`;
}
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export function validZone(zone: string) {
  try {
    if (zone) new Intl.DateTimeFormat("en", { timeZone: zone });
  } catch {
    throw Error("Use a time zone such as Europe/Paris.");
  }
  return zone;
}
export function time(iso: string, zone = deviceZone()) {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: zone,
    timeZoneName: "short",
  }).format(new Date(iso));
}
export function day(iso: string, zone: string) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: zone }).format(new Date(iso));
}
export function dateValue(date: string) {
  const t = Date.parse(date + "T00:00:00Z");
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== date)
    throw Error("Use a valid date in YYYY-MM-DD format.");
  return t;
}
// First real instant of a calendar date, including zones that skip midnight.
export function boundary(date: string, zone: string, after = false) {
  const utc = dateValue(date) + (after ? 86400000 : 0);
  const target = new Date(utc).toISOString().slice(0, 10);
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: zone });
  let lo = utc - 86400000,
    hi = utc + 86400000;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (fmt.format(mid) < target) lo = mid + 1;
    else hi = mid;
  }
  return new Date(lo).toISOString();
}
export function upcoming(rows: Booking[], now = Date.now()) {
  return rows
    .filter((b) => b.status === "accepted" && Date.parse(b.end) > now)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
}
export function countdown(b: Booking, now = Date.now()) {
  const mins = Math.ceil((Date.parse(b.start) - now) / 60000);
  return mins <= 0 ? "In progress" : mins < 60 ? `In ${mins} min` : time(b.start);
}
export const callLink = (b: Booking) => https(b.meetingUrl)?.href ?? https(b.location)?.href;
