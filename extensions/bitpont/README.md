# Bitpont

Run **Preview Swap or Bridge**. Choose a route, enter a positive amount in the asset you are sending and select **Check Quote**. Use **Refresh Quote** for a new estimate. The preview clears after 30 seconds or earlier if the bridge quote expires.

- Swap SOL and USDC on Solana in either direction.
- Bridge USDC between Solana and Base, Ethereum or Arbitrum in either direction.

The preview shows the included fee amount, token and whether it comes from the input or output. A separate source fee can be in ETH even when both sides of the bridge use USDC. The preview subtracts request time from the server's validity window.

**Review Route on Bitpont** opens the selected pair in your browser. Enter the amount again and check the new quote, receiving network, address and fees. Network gas is outside the preview. Bitpont can earn a fee on eligible transactions. [How fees work](https://www.bitpont.com/fees/)

## Data and limits

The command sends the selected public token identifiers, networks, amount and 0.5% slippage tolerance to [Bitpont’s hosted quote service](https://www.bitpont.com/help/ai-agents/connect-bitpont-mcp/) only on request. The browser link carries only the route. No account or API key is needed to preview quotes. The extension cannot access a wallet, sign, submit, or confirm a payment. Availability changes with the amount and provider.

## Development

Use Node.js 24 and run `npm ci`, `npm test`, `npm run typecheck` and `npm run build`. The tests use mock responses and make no network calls.
