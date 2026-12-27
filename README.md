# SEC Form D Filings — Amount Sold & Amendment Tracker

Track federal **SEC EDGAR Form D** exempt offering notices (`D`) and amended notices (`D/A`), deduplicated by accession number, at **$2.20 / 1,000 filings** (`$0.0022` per delivered record).

### What Each Record Contains
- `accession` & `cik` — Unique SEC EDGAR accession number and Central Index Key.
- `formType` & `isAmendment` — Distinguishes original `D` notices from `D/A` amendments (`newOnly: true` filters strictly to original `D` notices).
- `filingDate` & `dateOfFirstSale` — EDGAR filing date (`YYYY-MM-DD`) and reported first-sale date when disclosed.
- `amountSoldUsd`, `totalOfferingUsd`, `isIndefiniteOffering` — Reported capital sold and total offering ceiling (or `isIndefiniteOffering: true`).
- `industryGroup`, `location`, `secFilingXmlUrl` — SEC industry group (with pooled funds and real-estate SPVs excluded when `excludeFunds: true`) and direct link to `primary_doc.xml`.
- **Clean Compliance Scope:** Returns verified federal filing attributes only—no guessed corporate domains, officer contact guesses, or scraped personal emails.

### Example Input (`$1M+` Amount Sold in Last 7 Days)
```json
{
  "daysBack": 7,
  "minAmountSoldUsd": 1000000,
  "newOnly": true,
  "excludeFunds": true,
  "limit": 25
}
```
