# Newly-Funded US Startups B2B Leads Scraper — SEC EDGAR Form D (`$2.20 / 1,000` leads)

Catch **newly-funded US startups weeks before TechCrunch, Crunchbase, or PitchBook announce the round** — at **`$2.20 / 1,000` funded startup leads** (`$0.0022 / lead`, `56%` cheaper than legacy `$5/1k` startup lists, zero Crunchbase cookies or residential proxies required).

Under US federal law, startups raising Regulation D seed or venture capital must file **SEC Form D (`primary_doc.xml`)** within 15 days of the first wire. Raw SEC filings lack website domains and email addresses — **this Actor bridges that gap automatically**:

1. **Real-Time SEC EDGAR Form D XML Parsing:** Extracts exact `amountSoldUsd` (capital already wired), `totalOfferingUsd`, `filingDate`, `isFirstSale`, `industryGroup`, `location` (city & state), direct `issuerPhone`, and named `executiveOfficers` (CEOs, Founders, Directors).
2. **Automatic VC, REIT & Real-Estate SPV Noise Removal:** Filters out `Pooled Investment Fund` LPs, REITs, and passive real-estate syndicates by default so every row is a real operating company.
3. **Auto-Resolved Corporate Website, Verified B2B Emails & DNS Tech Stack:** Resolves the legal Delaware/operating entity name (`Acme Technologies Inc.`) into its live website domain, crawls `/`, `/contact`, and `/privacy` (decoding Cloudflare `data-cfemail`), checks `1.1.1.1` DoH `MX` deliverability, fingerprints `35+` DNS `TXT` enterprise SaaS contracts (`OpenAI Enterprise`, `Stripe`, `HubSpot`, `Atlassian`), and counts active open ATS jobs.

## Example Input

```json
{
  "daysBack": 10,
  "minAmountSoldUsd": 250000,
  "industry": "Technology",
  "excludeFunds": true,
  "limit": 15
}
```

## Direct MCP & REST API Access

Also available directly via Streamable HTTP MCP (`https://brassperch.com/mcp/b2b`, tool `newly_funded_startups`) and REST (`GET https://brassperch.com/api/b2b/funded-startups`).
