# Website Tech Stack & MX Lookup — Evidence by Domain

Inspect public DNS-over-HTTPS (`MX`, `SPF`, `DMARC`, and `TXT` domain-verification markers) alongside visible homepage frontend and analytics script signatures by domain at **$0.50 / 1,000 domains** (`$0.0005` per successful domain check; failed checks cost `$0`).

### Output Fields
- `domain`, `companyName`, `title`, `description`
- `hasMxRecords`, `mxProvider`, `mxRecords`, `hasSpf`, `hasDmarc` *(Note: DNS MX presence indicates domain mail routing, not individual mailbox verification.)*
- `dnsTxtMarkers` — Public DNS TXT verification tokens observed on the root domain (note: TXT tokens indicate historical or active domain verification, not active paid contracts).
- `frontendAndAnalytics` & `atsBoard` — Visible frontend framework/script hosts and linked public career-board slug if present.
- **No Personal Data:** Does not infer named people, guess individual email addresses, or decode obfuscated personal contacts.
