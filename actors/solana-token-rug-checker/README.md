# Solana Token Rug Checker & Meme Coin Security API

Batch-audit **Solana SPL tokens** (Raydium, Pump.fun, Meteora, Orca, Jupiter) in one API call or AI agent workflow.

## What Every Audit Checks On-Chain
- **SPL Mint Binary Header (82-byte Solana account decode):** Exact `decimals`, raw supply, `mintAuthority` (renounced vs active), and `freezeAuthority` (renounced vs active).
- **RugCheck & Holder Concentration:** Top-10 holder concentration `%` and protocol danger flags.
- **Live Solana DEX Liquidity & Flow:** Total USD liquidity, 24h volume, FDV, and 24h buy/sell transaction ratio.
- **Clear Verdict:** `SAFE`, `CAUTION`, `HIGH_RISK`, or `RUG_ALERT` plus a `0–100` risk score.

## Example Input
```json
{
  "mints": [
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
  ]
}
```

> **Ultra-Competitive `$4.00 / 1,000` Audits (`$0.004`/token) · Pay-Per-Event Guarantee:** Charged **only** after a verified `200 OK` audit item is written to your dataset.
