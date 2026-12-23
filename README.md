# Solana & Base Token Rug Check, DeFi Yields & Web Search (MCP + Batch API)

Fast, multi-chain crypto security intelligence, DeFi/HyperEVM yield scanning, 6-chain EVM wallet valuation, real-time web/news/dev/crypto search, and clean LLM Markdown webpage extraction — powered by **Brass Perch Intel** (`https://brassperch.com/intel`).

## Supported Tools (Single or Batch up to 100 Items/Run)

| Tool (`input.tool`) | Price / Event | What It Returns |
| :--- | :--- | :--- |
| **`token_verdict`** | `$0.025` | Audits any **Solana SPL mint** or **Base / Ethereum / Arbitrum / Optimism / Polygon / BNB (`0x...`)** token: RugCheck risks, mint/freeze authority, top-10 holder concentration, EVM honeypot bytecode scan, live DEX liquidity & `SAFE` / `CAUTION` / `HIGH_RISK` / `RUG_ALERT` verdict. |
| **`defi_yields`** | `$0.015` | Live DeFi yield & APY pools (`USDC`, `USDT`, `ETH`, `WHYPE`) across **Base, HyperEVM, Arbitrum, Optimism & Ethereum** with base vs. reward APY, TVL USD, and impermanent-loss risk. |
| **`wallet_portfolio`** | `$0.015` | Scans any `0x...` EVM wallet across 6 chains (**Base, Arbitrum, Optimism, Polygon, BNB Chain, Ethereum**) for native + `USDC`/`USDT` balances & live USD total. |
| **`web_search`** | `$0.012` | Structured JSON search across Google News, GitHub, StackOverflow, HackerNews, Wikipedia & DexScreener with entity summaries. |
| **`url_extract`** | `$0.015` | Fetches any public HTTPS URL at the Cloudflare edge and returns clean LLM-ready Markdown, meta/OG tags, JSON-LD structured data & links. |
| **`multichain_gas`** | `$0.005` | 7-chain gas prices (gwei), ERC-20 transfer USD cost, block numbers & live `ETH`/`BTC`/`SOL`/`POL`/`BNB`/`USDC` spot prices. |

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
