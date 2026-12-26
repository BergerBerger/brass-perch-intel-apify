# Shopify & WooCommerce Store Leads, Installed Apps & SKU Pricing Scraper (`$1.90 / 1,000` stores)

Profile any list of **Shopify or WooCommerce domains** — OR query our pre-indexed longitudinal store database by **installed app (`Klaviyo`, `Recharge`, `Gorgias`, `Triple Whale`, `Attentive`, `Yotpo`, `Judge.me`)** — at **`$1.90 / 1,000` stores** (`62%–65%` below legacy `$5.00–$5.50/1k` store lists, with live real-time catalog pricing & automated `agencyPitchSignals` instead of stale CSV exports).

## Built for DTC Agencies, Shopify App Founders, 3PLs & B2B SaaS Sales

1. **Live Catalog & Price-Point Telemetry:** Queries live `/products.json` (Shopify) and `/wp-json/wc/store/v1/products` (WooCommerce) to compute `skuCountSampled`, `inStockCount`, `minPrice`, `medianPrice`, `avgPrice`, `maxPrice`, `productTypes`, and `newestProductAt`.
2. **`45+` Installed Apps, Pixels & BNPL Fingerprints:** Detects `Klaviyo`, `Recharge Subscriptions`, `Gorgias Helpdesk`, `Yotpo`, `Judge.me`, `Loox`, `Okendo`, `Stamped.io`, `Smile.io`, `LoyaltyLion`, `Triple Whale`, `Northbeam`, `Elevar`, `Attentive SMS`, `Postscript SMS`, `Rebuy Engine`, `Loop Returns`, `Afterpay`, `Klarna`, `Affirm`, `Shop Pay`, `Meta Pixel`, `TikTok Pixel`, plus `Shopify Plus` indicators.
3. **Verified Store Decision-Maker & Support Contacts:** Crawls `/`, `/contact`, and `/privacy-policy` (including Cloudflare `data-cfemail` decoding) + `1.1.1.1` DoH `MX` & DNS `TXT` enterprise stack verification.
4. **Search Indexed Stores by Competitor App:** Leave `domains` empty and pass `"installedApp": "Klaviyo"` (or `"Gorgias"`, `"Shopify"`, etc.) to pull pre-indexed DTC leads immediately.

## Example Input (Live Batch Profiling)

```json
{
  "domains": ["gymshark.com", "allbirds.com", "brooklinen.com", "ridge.com"]
}
```

## Example Input (Search Stores by Installed App)

```json
{
  "domains": [],
  "installedApp": "Klaviyo",
  "platform": "shopify",
  "limit": 25
}
```
