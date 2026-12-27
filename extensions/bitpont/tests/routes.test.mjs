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
    expiresAt: Date.now() + 12000,
    reviewUrl: base.path,
    fee: { bps: 40 },
    additionalSourceFee: {
      symbol: "ETH",
      decimals: 18,
      amount: "1000000000000000",
    },
  };
}
function stub(t, data) {
  return t.mock.method(globalThis, "fetch", async () =>
    Response.json({
      result: { structuredContent: { state: "available", data } },
    }),
  );
}

test("bridges use base units and keep the additional source fee separate", async (t) => {
  const fetch = stub(t, fixture());
  const p = await estimate(base, "25", new AbortController().signal);
  assert.equal(p.output, "24.58501");
  assert.equal(p.minimum, "24.5");
  assert.equal(p.extra, "0.001 ETH");
  assert.equal(p.fee, "0.4%");
  const [url, opts] = fetch.mock.calls[0].arguments;
  assert.equal(url, "https://www.bitpont.com/api/v1/mcp");
  assert.equal(opts.redirect, "error");
  const call = JSON.parse(opts.body).params;
  assert.equal(call.name, "bitpont_bridgeQuote");
  assert.equal(call.arguments.amount, "25000000");
  assert.equal(call.arguments.to, base.to.usdc);
});

test("Solana swaps send display units, with no wallet or transaction request", async (t) => {
  const mint = "So11111111111111111111111111111111111111112";
  const fetch = stub(t, {
    network: "solana",
    workspace: swap.path,
    quote: {
      submitted: false,
      amount: "25000000",
      inputMint: base.to.usdc,
      outputMint: mint,
      feeReady: true,
      fee: { bps: 40 },
      slippageBps: 50,
      outAmount: "410000000",
      minOut: "400000000",
    },
  });
  const p = await estimate(swap, "25", new AbortController().signal);
  assert.equal(p.output, "0.41");
  assert.equal(p.minimum, "0.4");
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

for (const [name, change] of Object.entries({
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
