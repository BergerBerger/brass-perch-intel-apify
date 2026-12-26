# Direct Career-Site Cross-ATS Jobs & B2B Hiring Signals API (`$0.95 / 1,000` jobs)

Search across **10,500+ live indexed open roles (`125+` career boards)** or live-ingest **any direct-from-employer career board** across **6 major Applicant Tracking Systems (Greenhouse, Ashby, Lever, SmartRecruiters, Workable & Recruitee)** — zero stale reposts, zero residential proxy overhead, and **pre-joined with company B2B contact emails, MX email provider, and DNS `TXT`-verified enterprise SaaS stack**.

Built for **Clay / n8n / Make GTM workflows, SDR outbound signal triggers, recruiting automation, and AI research agents** at **`$0.95 / 1,000` jobs** (`92%` cheaper than legacy `$12/1k` job feeds, `37%` cheaper than `$1.50/1k` scrapers).

## Why GTM & Recruiting Teams Use This Actor

1. **Direct Employer ATS Feeds (6 Providers):** Polls official career-site JSON endpoints (`Ashby`, `Greenhouse`, `Lever`, `SmartRecruiters`, `Workable`, `Recruitee`) and tracks longitudinal `firstSeenAt` + open/closed lifecycle every 15 minutes.
2. **Buying-Intent Tech Stack Extraction (`90+` Tags):** Extracts engineering, data, security, and GTM tools directly from full job descriptions (`Snowflake`, `Databricks`, `dbt`, `Kubernetes`, `SOC 2`, `ISO 27001`, `HubSpot`, `Salesforce`, `Clay`, `Rust`, `PyTorch`, `LLM`, `RAG`, `Anthropic`, `OpenAI`).
3. **Normalized Annual USD Compensation:** Parses both structured ATS compensation tiers (Ashby/Lever) and in-text USD salary ranges (hourly & annual normalized to `salaryMinUsd` / `salaryMaxUsd`).
4. **Pre-Joined B2B Company Contacts & DNS Stack:** Every job record automatically joins `verifiedEmails`, `mxProvider` (`Google Workspace`, `Microsoft 365`, etc.), and `dnsTxtVerifiedSaas` (`OpenAI Enterprise`, `Stripe`, `Atlassian`, `HubSpot`, `Klaviyo`) from the Brass Perch Longitudinal B2B Entity Graph.
5. **Dual Modes (`jobs` vs `hiring_signals`):**
   - `mode: "jobs"` — 1 dataset row per open role.
   - `mode: "hiring_signals"` — 1 dataset row per hiring company summarizing matched open role count, remote ratio, highest USD salary, aggregated tech stack, and verified B2B decision-maker/company emails.

## Example Input

```json
{
  "query": "Engineer",
  "techSkill": "TypeScript",
  "remoteOnly": true,
  "minSalaryUsd": 140000,
  "mode": "jobs",
  "limit": 25
}
```

Or poll any specific employer career boards on demand:

```json
{
  "boards": ["ashby:linear", "greenhouse:anthropic", "greenhouse:cloudflare", "lever:plaid"],
  "mode": "hiring_signals",
  "limit": 10
}
```

## Direct MCP & REST API Access

Also available directly via Streamable HTTP MCP (`https://brassperch.com/mcp/b2b`, tool `ats_jobs_search`) and REST (`GET https://brassperch.com/api/b2b/jobs`).
