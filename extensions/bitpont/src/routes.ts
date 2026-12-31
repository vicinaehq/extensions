const solana = {
  name: "Solana",
  id: "solana:mainnet",
  usdc: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
};
const evm = [
  {
    name: "Base",
    id: "evm:8453",
    usdc: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913",
  },
  {
    name: "Ethereum",
    id: "evm:1",
    usdc: "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48",
  },
  {
    name: "Arbitrum",
    id: "evm:42161",
    usdc: "0xaf88d065e77c8cc2239327c5edb3a432268e5831",
  },
];
const sol = "So11111111111111111111111111111111111111112";
const endpoint = "https://www.bitpont.com/api/v1/mcp";

function bridge(from: typeof solana, to: typeof solana) {
  return {
    title: `Bridge USDC · ${from.name} → ${to.name}`,
    path: `/bridge/${from.name.toLowerCase()}/usdc/${to.name.toLowerCase()}/usdc/`,
    sell: "USDC",
    buy: "USDC",
    from,
    to,
  };
}

export const routes = [
  ...evm.flatMap((chain) => [bridge(solana, chain), bridge(chain, solana)]),
  {
    title: "Swap on Solana · USDC → SOL",
    path: "/swap/usdc/sol/",
    sell: "USDC",
    buy: "SOL",
  },
  {
    title: "Swap on Solana · SOL → USDC",
    path: "/swap/sol/usdc/",
    sell: "SOL",
    buy: "USDC",
  },
];

export type Route = (typeof routes)[number];

export function parseAmount(text: string, token: string) {
  const decimals = token === "SOL" ? 9 : 6;
  const amount = text.trim();
  if (!/^\d{1,12}(?:\.\d+)?$/.test(amount)) return;
  const [whole, fraction = ""] = amount.split(".");
  if (fraction.length > decimals) return;
  const units = (whole + fraction.padEnd(decimals, "0")).replace(/^0+/, "");
  if (units) return { units, amount: amount.replace(/^0+(?=\d)/, "") };
}

function format(units: unknown, decimals: number) {
  if (typeof units !== "string" || !/^\d{1,78}$/.test(units))
    throw Error("Invalid units");
  const padded = units.padStart(decimals + 1, "0");
  const fraction = padded.slice(-decimals).replace(/0+$/, "");
  return padded.slice(0, -decimals) + (fraction ? "." + fraction : "");
}

export async function estimate(
  route: Route,
  amount: string,
  signal: AbortSignal,
) {
  const input = parseAmount(amount, route.sell);
  if (!input) throw Error("Invalid amount");
  const { amount: displayAmount, units: baseUnits } = input;
  const swap = !("from" in route);
  const from = route.sell === "SOL" ? sol : solana.usdc;
  const to = route.buy === "SOL" ? sol : solana.usdc;
  // swapNetworkQuote accepts display units but returns quote.amount in base
  // units (25 USDC -> "25000000", 0.5 SOL -> "500000000"). Bridge uses
  // base units both ways. See the captured MCP cases in routes.test.mjs.
  const args = swap
    ? { network: "solana", from, to, amount: displayAmount }
    : {
        sourceChain: route.from.id,
        destinationChain: route.to.id,
        from: route.from.usdc,
        to: route.to.usdc,
        amount: baseUnits,
      };

  const started = Date.now();
  const res = await fetch(endpoint, {
    method: "POST",
    signal,
    redirect: "error",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: swap ? "bitpont_swapNetworkQuote" : "bitpont_bridgeQuote",
        arguments: { ...args, slippageBps: 50 },
      },
    }),
  });
  if (!res.ok) throw Error("Service unavailable");
  const result = (await res.json()).result;
  const response = result?.structuredContent;
  const data = response?.data;
  if (result?.isError || response?.state !== "available" || !data)
    throw Error("No quote");

  // Never use a remote URL for navigation. Check the returned market against the selected pair.
  const q = swap ? data.quote : data;
  if (q?.submitted !== false || q.amount !== baseUnits || q.warning)
    throw Error("Unconfirmed quote");
  if (swap) {
    if (
      data.network !== "solana" ||
      data.workspace !== route.path ||
      q.inputMint !== from ||
      q.outputMint !== to ||
      q.slippageBps !== 50 ||
      q.feeReady !== true
    )
      throw Error("Unexpected swap");
  } else {
    for (const [asset, chain] of [
      [q.source, route.from],
      [q.destination, route.to],
    ] as const) {
      const address = chain.id.startsWith("evm:")
        ? asset?.address?.toLowerCase()
        : asset?.address;
      if (
        address !== chain.usdc ||
        asset.chainId !== chain.id ||
        asset.decimals !== 6 ||
        asset.symbol !== "USDC" ||
        asset.isVerified !== true
      )
        throw Error("Unexpected bridge asset");
    }
    if (q.reviewUrl !== route.path || q.executable !== false)
      throw Error("Unexpected bridge");
  }

  const decimals = route.buy === "SOL" ? 9 : 6;
  const output = format(q.outAmount, decimals);
  const minimum = format(q.minOut, decimals);
  if (BigInt(q.minOut) <= 0n || BigInt(q.minOut) > BigInt(q.outAmount))
    throw Error("Invalid minimum");
  const bps = q.fee?.bps;
  if (!Number.isInteger(bps) || bps < 0 || bps >= 10000)
    throw Error("Unknown fee");
  const side = swap ? q.fee.side : "input";
  if (swap) {
    if (
      (side !== "input" && side !== "output") ||
      q.fee.mint !== (side === "input" ? from : to)
    )
      throw Error("Unexpected swap fee asset");
  } else if (
    q.fee.state !== "quoted" ||
    q.fee.basis !== "source-input" ||
    q.fee.chainId !== route.from.id ||
    (route.from.id === solana.id
      ? q.fee.sourceAsset
      : q.fee.sourceAsset?.toLowerCase()) !== route.from.usdc
  ) {
    throw Error("Unexpected bridge fee asset");
  }
  const token = side === "input" ? route.sell : route.buy;
  const units = swap ? q.fee.amount : q.fee.expectedBaseUnits;
  const cost = format(units, token === "SOL" ? 9 : 6);
  if (side === "input") {
    if (BigInt(units) !== (BigInt(baseUnits) * BigInt(bps)) / 10000n)
      throw Error("Inconsistent input fee");
  } else {
    // The quoted output is net of the fee. Allow one base unit of rounding.
    const expected = (BigInt(q.outAmount) * BigInt(bps)) / BigInt(10000 - bps);
    const delta = BigInt(units) - expected;
    if (delta < -1n || delta > 1n) throw Error("Inconsistent output fee");
  }
  const extra = q.additionalSourceFee;
  if (
    extra &&
    (swap ||
      !("from" in route) ||
      route.from.id === solana.id ||
      extra.symbol !== "ETH" ||
      extra.decimals !== 18)
  )
    throw Error("Unexpected source fee");
  // Use the server's validity interval. Request time can only shorten it.
  const served = response.servedAt;
  if (!Number.isSafeInteger(served) || served <= 0) throw Error("Invalid time");
  let expires = started + 30000;
  if (!swap && q.expiresAt == null) throw Error("Missing bridge expiry");
  for (const deadline of [q.expiresAt, response.expiresAt]) {
    if (deadline == null) continue;
    if (!Number.isSafeInteger(deadline)) throw Error("Invalid expiry");
    expires = Math.min(expires, started + (deadline - served));
  }
  const now = Date.now();
  if (now < started || expires <= now) throw Error("Quote expired");
  return {
    output,
    minimum,
    fee: `${cost} ${token} (${bps / 100}% of ${side})`,
    extra: extra ? format(extra.amount, 18) + " ETH" : null,
    expires,
  };
}
