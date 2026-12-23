# Solana & Base Token Rug Check, DeFi Yields & Web Search (MCP + Batch API)

Fast, multi-chain crypto security intelligence, DeFi/HyperEVM yield scanning, 6-chain EVM wallet valuation, real-time web/news/dev/crypto search, and clean LLM Markdown webpage extraction — powered by **Brass Perch Intel** (`https://brassperch.com/intel`).

## Supported Tools (Single or Batch up to 100 Items/Run)

| Tool (`input.tool`) | Price / Event | What It Returns |
| :--- | :--- | :--- |
| **`token_verdict`** | `$0.004` (`$4.00/1k`) | Audits any **Solana SPL mint** or **Base / Ethereum / Arbitrum / Optimism / Polygon / BNB (`0x...`)** token: RugCheck risks, mint/freeze authority, top-10 holder concentration, EVM honeypot bytecode scan, live DEX liquidity, `executionGuard` (`maxSafeSwapUsd`, `recommendedMaxSlippageBps`) & `SAFE` / `CAUTION` / `HIGH_RISK` / `RUG_ALERT` verdict. |
| **`defi_yields`** | `$0.002` (`$2.00/1k`) | Live DeFi yield & APY pools (`USDC`, `USDT`, `ETH`, `WHYPE`) across **Base, HyperEVM, Arbitrum, Optimism & Ethereum** with base vs. reward APY, TVL USD, and impermanent-loss risk. |
| **`wallet_portfolio`** | `$0.0025` (`$2.50/1k`) | Scans any `0x...` EVM wallet or **Solana base58 wallet** across 8 chains (**Base, Arbitrum, Optimism, Polygon, BNB Chain, Ethereum, HyperEVM + Solana Mainnet**) for native + `USDC`/`USDT`/`WETH`/`WBTC`/`cbBTC`/`DAI`/`WHYPE` balances, `allocationPct` & live USD total. |
| **`web_search`** | `$0.0025` (`$2.50/1k`) | 8-source RRF + BM25 ranked search across HackerNews, GitHub, arXiv, StackOverflow, Reddit, Wikipedia, Google News & DexScreener with `synthesizedContext` RAG digest. |
| **`url_extract`** | `$0.0015` (`$1.50/1k`) | Fetches any public HTTPS URL at the Cloudflare edge and returns boilerplate-stripped GFM Markdown (fenced code blocks, GFM tables, TOC, `estimatedTokens`), meta/OG tags, JSON-LD & links. |
| **`multichain_gas`** | `$0.001` (`$1.00/1k`) | 8-chain EIP-1559 + Solana priority fees, native/ERC-20/DEX swap USD costs, `routingVerdict` (`cheapestChain`) & live `ETH`/`BTC`/`SOL`/`POL`/`BNB`/`HYPE`/`USDC` spot prices. |

> **Zero Charge on Errors:** Pay-per-event billing (`Actor.charge`) runs **only** after a verified `200 OK` result is returned for each item.

## Quick Input Examples

### 1. Batch Audit Solana SPL & Base Tokens (`token_verdict`)
```json
{
  "tool": "token_verdict",
  "addresses": [
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"
  ]
}
```

### 2. Scan Top Base & HyperEVM Stablecoin Yields (`defi_yields`)
```json
{
  "tool": "defi_yields",
  "symbol": "USDC",
  "chain": "All",
  "minTvlUsd": 100000
}
```

### 3. Batch Convert Documentation Pages to LLM Markdown (`url_extract`)
```json
{
  "tool": "url_extract",
  "urls": [
    "https://brassperch.com/intel"
  ]
}
```

## Direct Remote MCP & x402 Endpoints
You can also connect any MCP client (Claude Code, Cursor, Windsurf, VS Code Copilot) directly to `https://brassperch.com/mcp/intel` (includes 3 free calls/day, `$1-$10` prepaid `bp_pro_*` Bearer keys at `https://brassperch.com/intel`, and Base/Solana `x402 v2` micropayments).
