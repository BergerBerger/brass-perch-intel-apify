# Direct Career-Site Cross-ATS Jobs & B2B Hiring Signals API (`$0.95 / 1,000` jobs)

Query **17,500+ live indexed open roles (`145+` employer career boards)** or poll direct-from-employer career boards across **6 Applicant Tracking Systems (Greenhouse, Ashby, Lever, SmartRecruiters, Workable & Recruitee)** — zero stale aggregator reposts, zero residential proxy overhead, and pre-joined with available company contact emails, `MX` provider, and DNS `TXT` domain-verification signals.

Built for **Clay / n8n / Make GTM watchlists, recruiting pipelines, and daily SDR hiring-signal triggers** at **`$0.95 / 1,000` records** (up to `100` jobs or company hiring signals per run).

## Why Recruiting & GTM Teams Schedule This Actor

1. **Direct Employer Career-Site Feeds (6 ATS Providers):** Tracks direct JSON postings across `Ashby`, `Greenhouse`, `Lever`, `SmartRecruiters`, `Workable`, and `Recruitee` with source `firstSeenAt` observation timestamps.
2. **Tech-Stack Keyword Extraction (`90+` Tags):** Extracts engineering, data, security, and GTM keywords from role descriptions (`Python`, `TypeScript`, `Rust`, `Snowflake`, `Databricks`, `dbt`, `Kubernetes`, `SOC 2`, `HubSpot`, `Salesforce`, `LLM`, `RAG`).
3. **Normalized Annual USD Compensation:** Parses structured ATS salary bands and in-text USD ranges (`salaryMinUsd` / `salaryMaxUsd` when published by the employer).
4. **Dual Modes (`hiring_signals` vs `jobs`):**
   - `mode: "hiring_signals"` — 1 deduplicated row per hiring employer career board summarizing open role count, remote role count, highest published USD salary, sample role URLs, and available domain contacts.
   - `mode: "jobs"` — 1 row per individual job posting (`jobId`, `title`, `url`, `firstSeenAt`, `techKeywords`).

## Ready-to-Schedule Daily Watchlist Presets

Open a preconfigured task to preview its inputs and run it on Apify.

- [Remote engineering signals from the last 24 hours](https://apify.com/hazelnut_peak/ats-jobs-b2b-hiring-signals-api/examples/remote-engineering-hiring-signals-24h?utm_source=apify_ats_readme)
- [Remote Python engineering signals from the last 7 days](https://apify.com/hazelnut_peak/ats-jobs-b2b-hiring-signals-api/examples/python-engineering-hiring-signals-7d?utm_source=apify_ats_readme)

Both tasks return up to 25 employer boards. The time window starts when a matching role was first observed. For recurring runs, save a copy and set a schedule in Apify. You can also paste either preset below into the JSON input tab.

### 1. Remote Engineering Hiring Signals — Last 24 Hours
```json
{
  "query": "Engineer",
  "remoteOnly": true,
  "postedWithinHours": 24,
  "mode": "hiring_signals",
  "limit": 25
}
```

### 2. Python Engineering Hiring Signals — Last 7 Days
```json
{
  "query": "Engineer",
  "techSkill": "Python",
  "remoteOnly": true,
  "postedWithinHours": 168,
  "mode": "hiring_signals",
  "limit": 25
}
```

## Automating Recurring Runs on Apify
Click **Save as a new task** in Apify Console and attach a daily **Schedule** (`24h` or `7d` window) to push fresh hiring signals directly to Webhooks, Clay, Google Sheets, Make, or n8n.
