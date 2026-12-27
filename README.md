# Newly-Funded US Startups B2B Leads Scraper — SEC EDGAR Form D (`$2.20 / 1,000` leads)

Catch **newly-funded US operating startups from federal SEC EDGAR Form D filings** — at **`$2.20 / 1,000` funded startup leads** (`$0.0022 / lead`, zero Crunchbase cookies or residential proxies required).

Under US federal law, companies raising Regulation D seed or venture capital file **SEC Form D (`primary_doc.xml`)** within 15 days of the first sale. Raw SEC filings lack website domains and email addresses — **this Actor bridges that gap automatically** where public corporate websites exist:

1. **SEC EDGAR Form D XML Parsing:** Extracts reported `amountSoldUsd`, `totalOfferingUsd`, `filingDate`, `isFirstSale`, `industryGroup`, `location` (city & state), `issuerPhone`, named `executiveOfficers`, and direct `secFilingXmlUrl` proof.
2. **Automatic Fund, REIT & Real-Estate SPV Filtering:** Excludes `Pooled Investment Fund`, REITs, and passive real-estate syndicates by default (`excludeFunds: true`).
3. **Optional Corporate Website, Public Email & DNS Tech Fingerprinting:** Attempts to resolve the filing entity to its public corporate domain and crawl `/`, `/contact`, and `/privacy` for published contact emails, `MX` mail-provider status, and DNS `TXT` domain-verification tokens (`Stripe`, `OpenAI`, `HubSpot`, `Atlassian`, etc.). *(Note: early stealth filings without a public website return `domain: null` and `verifiedEmails: []` while preserving full SEC filing, officer, and phone fields.)*

## Example Input (Up to `50` Filings per Run)

```json
{
  "daysBack": 10,
  "minAmountSoldUsd": 250000,
  "industry": "Technology",
  "excludeFunds": true,
  "limit": 15
}
```

## Scheduling Daily Watchlists on Apify

Save your preferred `industry` and `minAmountSoldUsd` filters as an **Apify Saved Task** and attach an **Apify Schedule** (`0 8 * * *` daily) to stream new Form D operating-company filings straight into Clay, HubSpot, Slack, Make, or n8n via Apify Datasets.
