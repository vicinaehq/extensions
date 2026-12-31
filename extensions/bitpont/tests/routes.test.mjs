import assert from "node:assert/strict";
import test from "node:test";
import { estimate, parseAmount, routes } from "../src/routes.ts";

test("rejects amounts that would round, overflow the field or silently change units", () => {
  for (const bad of [
    "",
    "0",
    "0.0",
    "-3",
    "1,5",
    "1e4",
    "1234567890123",
    "0.0000001",
  ])
    assert.equal(parseAmount(bad, "USDC"), undefined);
  assert.equal(parseAmount("0.000000001", "SOL").units, "1");
  assert.equal(parseAmount("00025.000001", "USDC").units, "25000001");
});

const base = routes.find(
  (route) => route.path === "/bridge/base/usdc/solana/usdc/",
);
const swap = routes.find((route) => route.path === "/swap/usdc/sol/");
function asset(chain) {
  return {
    chainId: chain.id,
    address: chain.usdc,
    decimals: 6,
    isVerified: true,
    symbol: "USDC",
  };
}
function fixture() {
  return {
    source: asset(base.from),
    destination: asset(base.to),
    amount: "25000000",
    outAmount: "24585010",
    minOut: "24500000",
    submitted: false,
    executable: false,
    expiresAt: Date.now() + 12000,
    reviewUrl: base.path,
    fee: {
      state: "quoted",
      basis: "source-input",
      chainId: base.from.id,
      sourceAsset: base.from.usdc,
      expectedBaseUnits: "100000",
      bps: 40,
    },
    additionalSourceFee: {
      symbol: "ETH",
      decimals: 18,
      amount: "1000000000000000",
    },
  };
}
function stub(t, data, servedAt = Date.now()) {
  return t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      result: { structuredContent: { state: "available", data, servedAt } },
    }),
  );
}

test("bridges use base units and keep the additional source fee separate", async (t) => {
  const fetch = stub(t, fixture());
  const p = await estimate(base, "25", new AbortController().signal);
  assert.equal(p.output, "24.58501");
  assert.equal(p.minimum, "24.5");
  assert.equal(p.extra, "0.001 ETH");
  assert.equal(p.fee, "0.1 USDC (0.4% of input)");
  const [url, opts] = fetch.mock.calls[0].arguments;
  assert.equal(url, "https://www.bitpont.com/api/v1/mcp");
  assert.equal(opts.redirect, "error");
  const call = JSON.parse(opts.body).params;
  assert.equal(call.name, "bitpont_bridgeQuote");
  assert.equal(call.arguments.amount, "25000000");
  assert.equal(call.arguments.to, base.to.usdc);
});

function swapFixture() {
  const mint = "So11111111111111111111111111111111111111112";
  return {
    network: "solana",
    workspace: swap.path,
    quote: {
      submitted: false,
      amount: "25000000",
      inputMint: base.to.usdc,
      outputMint: mint,
      feeReady: true,
      fee: { bps: 40, side: "output", mint, amount: "1646586" },
      slippageBps: 50,
      outAmount: "410000000",
      minOut: "400000000",
    },
  };
}

test("Solana swaps send display units, with no wallet or transaction request", async (t) => {
  const data = swapFixture();
  const mint = data.quote.outputMint;
  const fetch = stub(t, data);
  const p = await estimate(swap, "25", new AbortController().signal);
  assert.equal(p.output, "0.41");
  assert.equal(p.minimum, "0.4");
  assert.equal(p.fee, "0.001646586 SOL (0.4% of output)");
  assert.equal(p.extra, null);
  assert.deepEqual(JSON.parse(fetch.mock.calls[0].arguments[1].body).params, {
    name: "bitpont_swapNetworkQuote",
    arguments: {
      network: "solana",
      from: base.to.usdc,
      to: mint,
      amount: "25",
      slippageBps: 50,
    },
  });
});

// Projected bitpont_swapNetworkQuote responses from 2026-12-31 03:36 UTC.
// The request and response deliberately use different amount units.
for (const [path, sent, returned, outAmount, minOut, cost] of [
  ["/swap/usdc/sol/", "25", "25000000", "406765081", "404731256", "1633594"],
  ["/swap/sol/usdc/", "0.5", "500000000", "30483081", "30330666", "122422"],
]) {
  test(`${path} sends ${sent} and matches ${returned} base units`, async (t) => {
    const route = routes.find((r) => r.path === path);
    const data = swapFixture();
    const q = data.quote;
    data.workspace = path;
    if (route.sell === "SOL")
      [q.inputMint, q.outputMint] = [q.outputMint, q.inputMint];
    Object.assign(q, { amount: returned, outAmount, minOut });
    q.fee = { ...q.fee, mint: q.outputMint, amount: cost };
    const fetch = stub(t, data);
    const run = () => estimate(route, sent, new AbortController().signal);
    await run();
    const call = JSON.parse(fetch.mock.calls[0].arguments[1].body).params;
    assert.equal(call.name, "bitpont_swapNetworkQuote");
    assert.equal(call.arguments.amount, sent);
    q.amount = sent;
    await assert.rejects(run(), /Unconfirmed quote/);
  });
}

test("input fees use the source mint and six USDC decimals", async (t) => {
  const data = swapFixture();
  data.quote.fee = { side: "input", bps: 40, mint: base.to.usdc, amount: "100000" };
  stub(t, data);
  const q = await estimate(swap, "25", new AbortController().signal);
  assert.equal(q.fee, "0.1 USDC (0.4% of input)");
});

for (const fee of [
  { side: "unknown" },
  { mint: base.to.usdc },
  { amount: "1646588" },
]) {
  test("rejects inconsistent swap fee " + JSON.stringify(fee), async (t) => {
    const data = swapFixture();
    Object.assign(data.quote.fee, fee);
    stub(t, data);
    await assert.rejects(estimate(swap, "25", new AbortController().signal));
  });
}

test("a slow local clock cannot extend the bridge validity window", async (t) => {
  const servedAt = Date.now() + 120000;
  stub(t, { ...fixture(), expiresAt: servedAt + 6000 }, servedAt);
  const quote = await estimate(base, "25", new AbortController().signal);
  assert.ok(quote.expires <= Date.now() + 6000);
});

test("a locally fast clock still allows a current server quote", async (t) => {
  const servedAt = Date.now() - 120000;
  stub(t, { ...fixture(), expiresAt: servedAt + 12000 }, servedAt);
  const quote = await estimate(base, "25", new AbortController().signal);
  assert.ok(quote.expires > Date.now());
});

test("an expired server quote cannot appear current on a slow clock", async (t) => {
  const servedAt = Date.now() + 120000;
  stub(t, { ...fixture(), expiresAt: servedAt - 1 }, servedAt);
  await assert.rejects(estimate(base, "25", new AbortController().signal));
});

for (const [name, change] of Object.entries({
  "wrong fee asset": (q) => (q.fee.sourceAsset = base.to.usdc),
  "wrong input fee": (q) => (q.fee.expectedBaseUnits = "99999"),
  "fee on another chain": (q) => (q.fee.chainId = "evm:1"),
  "unexpected execution": (q) => (q.executable = true),
  "unexpected network": (q) => (q.destination.chainId = "evm:1"),
  "wrong mint": (q) => (q.destination.address = base.from.usdc),
  "unverified token": (q) => (q.source.isVerified = false),
  "untrusted review link": (q) => (q.reviewUrl = "https://example.org"),
  "expired estimate": (q) => (q.expiresAt = Date.now() - 1),
  "mismatched amount": (q) => (q.amount = "25"),
  "impossible minimum": (q) => (q.minOut = "26000000"),
  "missing fee": (q) => delete q.fee,
  "unexpected source fee": (q) => (q.additionalSourceFee.symbol = "USDC"),
  "provider warning": (q) => (q.warning = "unavailable"),
})) {
  test("rejects " + name, async (t) => {
    const q = fixture();
    change(q);
    stub(t, q);
    await assert.rejects(estimate(base, "25", new AbortController().signal));
  });
}
