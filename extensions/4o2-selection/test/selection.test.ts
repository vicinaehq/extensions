import { afterEach, beforeEach, expect, test } from "bun:test";
import { createHash, createPublicKey, verify } from "node:crypto";
import { appId, origin, tasks, selectionFor } from "../src/tasks";
import { receiveCode } from "../src/loopback";

const realFetch = globalThis.fetch;
const storage = new Map();
let tokens: { accessToken: string; expiresIn: number; updatedAt: number } | undefined;
let authorize: (url: string) => Promise<void>;

Object.assign(globalThis, {
  vicinae: {
    environ: {},
    preferences: {},
    client: {
      Application: { open: (url: string) => authorize(url) },
      Storage: {
        get: (key: string) => storage.get(key),
        set: (key: string, value: unknown) => storage.set(key, value),
        remove: (key: string) => storage.delete(key),
      },
      OAuth: {
        getTokens: () => ({ set: tokens }),
        setTokens: (value: NonNullable<typeof tokens>) => {
          tokens = { ...value, updatedAt: Math.floor(Date.now() / 1000) };
        },
        removeTokens: () => {
          tokens = undefined;
        },
      },
    },
  },
});

// Load the real Vicinae JS SDK after installing the simulated desktop IPC boundary.
const { runHosted } = await import("../src/session");
const { runPersonal } = await import("../src/personal");
const { post } = await import("../src/http");
const hash = (value: string) => createHash("sha256").update(value).digest("base64url");
const signal = () => new AbortController().signal;
const status = () => {};

beforeEach(() => {
  storage.clear();
  tokens = undefined;
  authorize = async () => {
    throw new Error("Unexpected browser launch");
  };
  globalThis.fetch = async () => {
    throw new Error("Unexpected network call");
  };
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

test("one approval serves both commands with a fresh, verifiable proof per call", async () => {
  let browserWindows = 0;
  let exchanges = 0;
  let params: URLSearchParams;
  const ids = new Set();
  const slots: string[] = [];
  const token = "test-access-token";
  authorize = async (url) => {
    browserWindows++;
    expect(new URL(url).origin).toBe(origin);
    params = new URL(url).searchParams;
    expect(params.get("client_id")).toBe(appId);
    expect(params.get("scope")).toBe("openid invoke");
    expect(params.get("code_challenge_method")).toBe("S256");
    const redirect = params.get("redirect_uri")!;
    expect(redirect).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/vicinae\/callback$/);
    expect((await realFetch(redirect + "?state=other&code=unused")).status).toBe(400);
    await realFetch(redirect + "?" + new URLSearchParams({ state: params.get("state")!, code: "test-code" }));
  };
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body));
    if (url === origin + "/v1/oauth/token") {
      exchanges++;
      expect(body.app_id).toBe(appId);
      expect(body.grant_type).toBe("authorization_code");
      expect(body.code).toBe("test-code");
      expect(hash(body.code_verifier)).toBe(params.get("code_challenge"));
      expect(body.redirect_uri).toBe(params.get("redirect_uri"));
      expect(body.dpop_jkt).toBe(params.get("dpop_jkt"));
      return Response.json({
        access_token: token,
        token_type: "DPoP",
        expires_in: 2592000,
        scope: "openid invoke",
      });
    }
    expect(url).toBe(origin + "/v1/run");
    expect(init?.method).toBe("POST");
    expect(body.appId).toBe(appId);
    expect(body.input).toBe("Example selection");
    slots.push(body.slotId);
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer " + token);
    const [header, claims, signature] = headers.get("DPoP")!.split(".");
    const { jwk, alg, typ } = JSON.parse(Buffer.from(header, "base64url").toString());
    expect([alg, typ, jwk.crv, jwk.d]).toEqual(["ES256", "dpop+jwt", "P-256", undefined]);
    const { crv, kty, x, y } = jwk;
    expect(hash(JSON.stringify({ crv, kty, x, y }))).toBe(params.get("dpop_jkt"));
    const proof = JSON.parse(Buffer.from(claims, "base64url").toString());
    expect(proof).toMatchObject({ htu: url, htm: "POST", ath: hash(token) });
    expect(Math.abs(Date.now() / 1000 - proof.iat)).toBeLessThan(3);
    expect(ids.has(proof.jti)).toBe(false);
    ids.add(proof.jti);
    const key = createPublicKey({ format: "jwk", key: jwk });
    expect(
      verify(
        "sha256",
        Buffer.from(header + "." + claims),
        { key, dsaEncoding: "ieee-p1363" },
        Buffer.from(signature, "base64url"),
      ),
    ).toBe(true);
    return Response.json({ outputText: "Sample result" });
  };
  for (const task of [tasks.summarize, tasks.translate]) {
    expect(await runHosted(task, "Example selection", signal(), status)).toBe("Sample result");
  }
  expect(slots).toEqual([tasks.summarize.slotId, tasks.translate.slotId]);
  expect(tokens?.expiresIn).toBe(2592000);
  expect([browserWindows, exchanges, ids.size]).toEqual([1, 1, 2]);

  globalThis.fetch = async () => Response.json({ error: "revoked" }, { status: 403 });
  await expect(runHosted(tasks.translate, "passage", signal(), status)).rejects.toThrow("reconnect");
  expect(tokens).toBeUndefined();
  expect(storage.size).toBe(0);
});

test("canceling authorization releases the listener without exchanging a code", async () => {
  const controller = new AbortController();
  let address = "";
  await expect(
    receiveCode("state", controller.signal, async (uri) => {
      address = uri;
      controller.abort();
    }),
  ).rejects.toThrow();
  await expect(realFetch(address)).rejects.toThrow();
  await expect(
    receiveCode("state", signal(), async (uri) => {
      await realFetch(uri + "?state=state&error=access_denied");
    }),
  ).rejects.toThrow("canceled");
});

for (const format of ["seconds", "http-date"]) {
  test("Retry-After in " + format + " blocks another hosted request", async () => {
    let requests = 0;
    globalThis.fetch = async () => {
      requests++;
      const retry = format === "seconds" ? "90" : new Date(Date.now() + 90_000).toUTCString();
      return new Response("", { status: 429, headers: { "Retry-After": retry } });
    };
    await expect(post(origin + "/v1/run", {}, {}, signal())).rejects.toThrow("rate limited");
    await expect(runHosted(tasks.summarize, "passage", signal(), status)).rejects.toThrow("rate limited");
    expect(requests).toBe(1);
  });
}

test("personal fallback sends only the task, passage and personal credential to OpenAI", async () => {
  storage.set("retry-after:4O2", Date.now() + 90000);
  globalThis.fetch = async (url, init) => {
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe("Bearer test-personal-key");
    expect(headers.has("DPoP")).toBe(false);
    const body = JSON.parse(String(init?.body));
    expect(body.messages).toEqual([
      { role: "system", content: tasks.translate.prompt },
      { role: "user", content: "bonjour" },
    ]);
    expect(body.max_completion_tokens).toBe(tasks.translate.maxTokens);
    return Response.json({ choices: [{ message: { content: "Hello" } }] });
  };
  expect(await runPersonal(tasks.translate, "bonjour", "test-personal-key", signal())).toBe("Hello");
});

test("input limits count bytes and reject empty selections", () => {
  expect(() => selectionFor(tasks.summarize, "  ")).toThrow("Select a passage");
  expect(() => selectionFor(tasks.translate, "文".repeat(667))).toThrow("shorter");
  expect(selectionFor(tasks.translate, " bonjour ")).toBe("bonjour");
});
