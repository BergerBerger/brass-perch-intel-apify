# Base & Ethereum Honeypot Detector & Token Security API

Batch-scan **ERC-20 / BEP-20 token contracts** across **Base, Ethereum, Arbitrum, Optimism, Polygon, and BNB Chain** before trading or listing.

## What It Detects
- **Honeypot Orderflow:** Flags tokens with active 24h buys and zero sells.
- **Dangerous Bytecode Selectors:** Direct EVM `eth_getCode` analysis for `mint`, `blacklist`, `pause`, EIP-1967 / proxy patterns, and unrenounced `owner()`.
- **Live DEX Liquidity & Valuation:** Pulls live pool liquidity USD, 24h volume, FDV, and buy/sell counts.
