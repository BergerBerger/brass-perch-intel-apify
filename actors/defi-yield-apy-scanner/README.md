# Greenhouse & Lever Jobs API — Daily Job Board Sync

Sync a list of **Greenhouse and Lever** boards to your job database. Get stable IDs, new and changed roles, confirmed removals, and a record of missed checks. Recover up to **7 days of observed updates** after a skipped import, and preview board coverage at **$0** before paying.

### Pricing & Cost Predictability
- **Board Sync (`mode: "board_sync"`)**:
  - **`$0.025` per board** initial baseline (`board_baseline`, charged once on first complete sync — mutually exclusive with `board_day`).
  - **`$0.002` per board-day** complete check (`board_day`, capped at once per account/board/UTC day; includes missed-day catch-up events at no extra per-row fee).
  - **25-board daily sync cost:** **`$2.075` in month 1**, **`$1.50/month` ongoing** (before Bronze/Silver/Gold tier discounts of 10%/20%/30%).
  - **Zero charge** on `delivery: "preview"`, `delivery: "replay"`, or any `partial` / `failed` upstream scan.
- **Compatible Search & Watchlist Modes (`mode: "jobs"` | `"hiring_signals"`)**: **`$0.95 / 1,000` records** (`$0.00095` per delivered job or employer hiring-signal row).

### 3-Row `board_sync` Import Example (Synthetic Acceptance Fixture)

```json
[
  {
    "v": 1,
    "seq": 102,
    "eventId": "greenhouse:demo:81@102",
    "kind": "updated",
    "jobId": "greenhouse:demo:81",
    "boardKey": "greenhouse:demo",
    "title": "Senior Backend Engineer",
    "location": "Remote - US",
    "workplace": "remote",
    "salary": { "min": 175000, "max": 210000, "currency": "USD", "period": "year" },
    "url": "https://boards.greenhouse.io/demo/jobs/81",
    "changedFields": ["salary"],
    "proofScanIds": [82]
  },
  {
    "v": 1,
    "seq": 103,
    "eventId": "greenhouse:demo:82@103",
    "kind": "added",
    "jobId": "greenhouse:demo:82",
    "boardKey": "greenhouse:demo",
    "title": "Backend Engineer",
    "location": "London",
    "workplace": "hybrid",
    "salary": { "min": 80000, "max": 100000, "currency": "GBP", "period": "year" },
    "url": "https://boards.greenhouse.io/demo/jobs/82",
    "changedFields": ["isOpen"],
    "proofScanIds": [82]
  },
  {
    "v": 1,
    "seq": 104,
    "eventId": "greenhouse:demo:82@104",
    "kind": "removed",
    "jobId": "greenhouse:demo:82",
    "boardKey": "greenhouse:demo",
    "title": "Backend Engineer",
    "location": "London",
    "workplace": "hybrid",
    "salary": { "min": 80000, "max": 100000, "currency": "GBP", "period": "year" },
    "url": "https://boards.greenhouse.io/demo/jobs/82",
    "changedFields": ["isOpen"],
    "proofScanIds": [83, 84]
  }
]
```

### Why Niche Job Boards Use `board_sync` Instead of Snapshot Diffs
1. **No False Mass Deletions:** Removals (`kind: "removed"`) require **two consecutive exhaustive complete checks at least 4 hours apart**. Truncated pagination, HTTP failures, or count mismatches mark the scan `partial` or `failed` in the run's `MANIFEST` key-value record at `$0` and reset pending removal streaks.
2. **Recover Missed Weekend Runs:** If your scheduled task pauses over a weekend while a role opens on Saturday and closes on Sunday, Monday's run delivers both observed lifecycle events in sequence order at a single `$0.002` board-day check.
3. **Native Currency & Workplace Accuracy:** UK `GBP` (`£`) and `EUR` (`€`) salaries stay in their native ISO currency (`salary.currency`) instead of being mislabeled as USD, and `hybrid` postings are separated from `remote`.

### Ready-to-Schedule Public Example Tasks
- [Remote engineering signals from the last 24 hours](https://apify.com/hazelnut_peak/ats-jobs-b2b-hiring-signals-api/examples/remote-engineering-hiring-signals-24h)
- [Remote Python engineering signals from the last 7 days](https://apify.com/hazelnut_peak/ats-jobs-b2b-hiring-signals-api/examples/python-engineering-hiring-signals-7d)

#### Board Sync Input Preset (Save as Task & Schedule Daily at `08:00 UTC`)
```json
{
  "mode": "board_sync",
  "watchId": "engineering",
  "boards": ["greenhouse:stripe", "greenhouse:cloudflare", "lever:mistral"],
  "delivery": "auto",
  "maxBoards": 25
}
```
