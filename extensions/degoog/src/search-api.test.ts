import { test } from "node:test";
import assert from "node:assert/strict";
import { browserSearchUrl, instanceEndpoint, resolveFavicon, search } from "./search-api";

test("routes leading and trailing bangs to the command API", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    assert.equal(url.href, "https://example.com/base/api/command");
    assert.equal((init.headers as Record<string, string>).Authorization, "Bearer secret");
    assert.ok(["!jellyfin the matrix", "the matrix !jellyfin"].includes(JSON.parse(init.body as string).query));
    return Response.json({ type: "command", results: [{ title: "The Matrix", url: "https://media.example.com/movie/1", snippet: "1999" }] });
  });
  for (const query of ["!jellyfin the matrix", "the matrix !jellyfin"]) {
    const results = await search("https://example.com/base", query, "secret", new AbortController().signal);
    assert.equal(results[0].title, "The Matrix");
  }
});

test("provides a browser fallback for HTML-only commands", async (t) => {
  t.mock.method(globalThis, "fetch", async () => Response.json({ type: "command", title: "Jellyfin", html: "<div>Interactive content</div>" }));
  const results = await search("https://example.com", "!jellyfin the matrix", undefined, new AbortController().signal);
  assert.equal(results[0].title, "Jellyfin");
  assert.equal(new URL(results[0].url).searchParams.get("q"), "!jellyfin the matrix");
  assert.match(results[0].snippet, /interactive web panel/);
});

test("reports unknown or disabled commands", async (t) => {
  for (const [status, message] of [[404, /Unknown Degoog command/], [403, /plugin or engine is enabled/]] as const) {
    const mock = t.mock.method(globalThis, "fetch", async () => new Response("error", { status }));
    await assert.rejects(search("https://example.com", "!jellyfin test", undefined, new AbortController().signal), message);
    mock.mock.restore();
  }
});

test("preserves base paths and encodes browser queries", () => {
  assert.equal(instanceEndpoint(" https://example.com/degoog/?old=1#hash ", "api/search").href, "https://example.com/degoog/api/search");
  assert.equal(new URL(browserSearchUrl("http://localhost:4444", "a & b")).searchParams.get("q"), "a & b");
});

test("rejects unsafe and invalid instance URLs", () => {
  for (const url of ["example.com", "file:///tmp/test", "https://user:secret@example.com"]) {
    assert.throws(() => instanceEndpoint(url, "api/search"));
  }
});

test("uses native POST API with bearer auth and filters unsafe results", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: URL, init: RequestInit) => {
    assert.equal(url.href, "https://example.com/base/api/search");
    assert.equal(init.method, "POST");
    assert.deepEqual(JSON.parse(init.body as string), { query: "hello", type: "web", page: 1 });
    assert.equal((init.headers as Record<string, string>).Authorization, "Bearer secret");
    assert.equal(init.redirect, "error");
    return Response.json({ results: [{ title: "Hello", url: "https://example.org", snippet: "World" }, { url: "javascript:alert(1)" }, null] });
  });
  assert.deepEqual(await search("https://example.com/base", "hello", "secret", new AbortController().signal), [{ title: "Hello", url: "https://example.org", snippet: "World" }]);
});

test("resolves Degoog favicons without fetching them", () => {
  const instance = "https://example.com/degoog";
  assert.equal(resolveFavicon(instance, "/degoog/api/proxy/favicon?domain=test.org&sig=abc"), "https://example.com/degoog/api/proxy/favicon?domain=test.org&sig=abc");
  assert.equal(resolveFavicon(instance, "api/proxy/favicon?sig=abc"), "https://example.com/degoog/api/proxy/favicon?sig=abc");
  assert.equal(resolveFavicon(instance, "https://example.com/icon.png"), "https://example.com/icon.png");
  for (const value of [undefined, null, "", "  ", 42, "https://third-party.org/icon.png", "//third-party.org/icon.png", "javascript:alert(1)", "data:image/png;base64,abc", "https://user:pass@example.com/icon.png"]) {
    assert.equal(resolveFavicon(instance, value), undefined);
  }
});

test("returns favicon URLs without waiting for image downloads", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json({ results: [
    { title: "Hello", url: "https://example.org", snippet: "World", favicon: "/api/proxy/favicon?sig=abc" },
    { url: "https://other.org", favicon: "https://third-party.org/icon.png" },
  ] }));
  const results = await search("https://example.com", "hello", undefined, new AbortController().signal);
  assert.equal(results[0].favicon, "https://example.com/api/proxy/favicon?sig=abc");
  assert.equal(results[1].favicon, undefined);
  assert.equal(fetchMock.mock.callCount(), 1);
});

test("reports HTTP errors and unexpected responses", async (t) => {
  for (const [status, message] of [[401, /API Key/], [429, /rate limit/], [500, /HTTP 500/]] as const) {
    const mock = t.mock.method(globalThis, "fetch", async () => new Response("error", { status }));
    await assert.rejects(search("https://example.com", "hello", undefined, new AbortController().signal), message);
    mock.mock.restore();
  }
  t.mock.method(globalThis, "fetch", async () => Response.json({ unexpected: true }));
  await assert.rejects(search("https://example.com", "hello", undefined, new AbortController().signal), /Unexpected response/);
});
