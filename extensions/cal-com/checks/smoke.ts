// Run with Bun from the extension directory. No Cal.com credentials or network needed.
import assert from "node:assert/strict";
import { boundary, callLink, Client, countdown, day, endpoints, link, upcoming, segment } from "../src/api";
import { replaceDay, ranges } from "../src/hours";

const account = {
  id: "a",
  name: "Sample",
  service: "EU",
  username: "example",
  zone: "Europe/Paris",
  second: "America/New_York",
  ...endpoints("EU", "", ""),
};
assert.equal(account.api, "https://api.cal.eu/v2");
assert.equal(endpoints("Global", "", "").site, "https://cal.com");
assert.equal(
  endpoints("Self-hosted", "https://custom.example/api/v2/", "https://custom.example/").api,
  "https://custom.example/api/v2",
);
for (const bad of ["http://example.org/v2", "https://name@example.org/v2", "https://example.org/v2?q=1"])
  assert.throws(() => endpoints("Self-hosted", bad, account.site));
for (const bad of ["..", "a/b", "a?b", "%2e"]) assert.throws(() => segment(bad));
assert.equal(link(account, { id: 5, title: "Intro", slug: "intro", lengthInMinutes: 30 }), "https://cal.eu/example/intro");
for (const [date, length] of [
  ["2026-03-29", 23],
  ["2026-10-25", 25],
] as const) {
  const start = boundary(date, account.zone),
    end = boundary(date, account.zone, true);
  assert.equal(day(start, account.zone), date);
  assert.equal(Date.parse(end) - Date.parse(start), length * 3600000);
}
assert.throws(() => boundary("2026-02-29", account.zone));
assert.throws(() => ranges("08:00-11:00,10:30-12:00"));
assert.deepEqual(replaceDay([{ days: ["Monday", "Tuesday"], startTime: "08:00", endTime: "17:00" }], "Monday", ""), [
  { days: ["Tuesday"], startTime: "08:00", endTime: "17:00" },
]);
const now = Date.parse("2026-12-30T00:00:00Z");
const b = {
  uid: "one",
  title: "Review",
  start: "2026-12-30T00:12:00Z",
  end: "2026-12-30T00:42:00Z",
  status: "accepted",
  meetingUrl: "https://example.org/call",
};
assert.equal(countdown(b, now), "In 12 min");
assert.equal(callLink(b), b.meetingUrl);
assert.equal(callLink({ ...b, meetingUrl: "file:///etc/hosts" }), undefined);
assert.deepEqual(upcoming([{ ...b, status: "cancelled" }, b, { ...b, status: "pending" }], now), [b]);
const c = new Client(account, "fixture");
const original = globalThis.fetch;
const calls: { url: URL; options: RequestInit }[] = [];
try {
  globalThis.fetch = (async (url: URL, options: RequestInit) => {
    calls.push({ url, options });
    if (url.pathname.endsWith("/me")) return Response.json({ message: "fixture" }, { status: 401 });
    if (options.method === "DELETE") return new Response(null, { status: 204 });
    return Response.json({ status: "success", data: [b], pagination: { hasMore: true, nextCursor: "sample+/=" } });
  }) as typeof fetch;
  const first = await c.page({ path: "bookings", params: { status: "upcoming" } });
  await c.page({ path: "bookings", params: { cursor: first.pagination?.nextCursor } });
  assert.equal(calls[1].url.searchParams.get("cursor"), "sample+/=");
  await c.change("bookings", "POST", { eventTypeId: 5 });
  await c.change("bookings/one/reschedule", "POST", { start: b.start });
  await c.change("bookings/one/cancel", "POST", { cancellationReason: "Sample" });
  await c.change("me/ooo/4", "DELETE");
  assert.deepEqual(
    calls.map((r) => new Headers(r.options.headers).get("cal-api-version")),
    ["2026-05-01", "2026-05-01", "2026-02-25", "2026-02-25", "2026-02-25", "2024-06-14"],
  );
  await assert.rejects(c.get("me"), /Key rejected/);
  for (const { url, options } of calls) {
    assert.equal(url.origin, "https://api.cal.eu");
    assert(!url.href.includes("fixture"));
    assert.equal(options.redirect, "error");
  }
} finally {
  globalThis.fetch = original;
}
console.log("Cal.com smoke checks passed");
