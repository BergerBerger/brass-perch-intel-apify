import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { Socket } from "node:net";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const actorsRoot = process.cwd();
const workerRoot = join(actorsRoot, "../sync-brass-perch");

for (const name of Object.keys(process.env)) {
  if (/^(BRASS_PERCH_|APIFY_)/.test(name)) delete process.env[name];
}

const blocked = () => {
  throw new Error("Unexpected network request in offline Actor verification");
};
Socket.prototype.connect = blocked;
globalThis.fetch = blocked;

const sdk =
  "data:text/javascript," +
  encodeURIComponent("export const { Actor, log } = globalThis.__offlineActorSdk;");

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "apify") return { url: sdk, shortCircuit: true };
    return next(specifier, context);
  },
});

const { spyGoogleAdsTransparency } = await import(
  pathToFileURL(join(workerRoot, "src/b2b-intel.js")).href
);

let run;
globalThis.__offlineActorSdk = {
  Actor: {
    async init() {
      run.initialized = true;
    },
    async getInput() {
      return run.input;
    },
    async pushData(data) {
      run.rows.push(...[data].flat());
    },
    getChargingManager() {
      return { getPricingInfo: () => ({ isPayPerEvent: true, perEventPrices: run.prices }) };
    },
    async charge({ eventName, count }) {
      run.events.push(eventName);
      run.requested += count;
      const chargedCount = Math.max(0, Math.min(count, run.budget - run.charged));
      run.charged += chargedCount;
      return { chargedCount, eventChargeLimitReached: run.charged >= run.budget };
    },
    async fail(msg) {
      run.failed = true;
      run.failMessage = msg || "";
    },
    async exit() {
      run.exited = true;
    },
  },
  log: {
    info() {},
    warning() {
      run.warnings++;
    },
    error() {
      run.errors++;
    },
  },
};

let seq = 0;
async function exercise(dir, input, tool, fixture, budget = Infinity) {
  const root = join(actorsRoot, dir);
  const manifest = JSON.parse(readFileSync(join(root, ".actor/pay_per_event.json"), "utf8"));
  const prices = Object.fromEntries(Object.entries(manifest).map(([k, v]) => [k, v.eventPriceUsd]));
  run = {
    input,
    prices,
    budget,
    rows: [],
    events: [],
    tools: [],
    sentArgs: [],
    charged: 0,
    requested: 0,
    warnings: 0,
    errors: 0,
    failed: false,
    failMessage: "",
  };
  globalThis.fetch = async (_url, options) => {
    const request = JSON.parse(options.body);
    run.tools.push(request.params.name);
    run.sentArgs.push(request.params.arguments);
    const data = await fixture(request.params.arguments);
    return Response.json({
      jsonrpc: "2.0",
      id: request.id,
      result: {
        isError: Boolean(data.paymentRequired),
        content: [{ type: "text", text: JSON.stringify(data) }],
      },
    });
  };
  const entryPath = join(root, "src/main.js");
  process.argv[1] = entryPath;
  await import(pathToFileURL(entryPath).href);
  globalThis.fetch = blocked;
  assert.ok(run.initialized && run.exited);
  assert.ok(run.tools.length && run.tools.every((name) => name === tool));
  assert.ok(run.events.every((name) => prices[name] > 0));
  // Verify secrets are never duplicated in JSON-RPC arguments
  assert.ok(run.sentArgs.every((a) => !("apiKey" in a)));
  return run;
}

// 1) SEC 1-event budget: strictly publishes 1 row and charges 1 event (never 3 rows!)
const sec = await exercise(
  ".",
  { limit: 3 },
  "newly_funded_startups",
  () => ({
    fundedStartups: [1, 2, 3].map((n) => ({ entityName: "Fixture " + n, accession: String(n) })),
  }),
  1
);
assert.equal(sec.failed, false);
assert.deepEqual([sec.rows.length, sec.requested, sec.charged], [1, 1, 1]);

// 2) ATS Jobs 0-event budget: publishes 0 rows and charges 0 events
const atsZero = await exercise(
  "actors/defi-yield-apy-scanner",
  { limit: 3 },
  "ats_jobs_search",
  () => ({
    jobs: [1, 2].map((n) => ({ jobId: String(n), companyName: "Fixture " + n, title: "Engineer", url: "https://demo.example/" + n })),
  }),
  0
);
assert.equal(atsZero.failed, false);
assert.deepEqual([atsZero.rows.length, atsZero.charged], [0, 0]);

// 3) Domain enrichment: 3 upstream quota/auth refusals MUST fail the Actor (never exit green with 0 rows!)
const domains = await exercise(
  "actors/website-to-markdown-scraper",
  { domains: ["one.invalid", "two.invalid", "three.invalid"] },
  "b2b_domain_enrich",
  () => ({ paymentRequired: true, message: "Trial exhausted" })
);
assert.equal(domains.failed, true, "Total upstream failure must trigger Actor.fail()");
assert.equal(domains.rows.length, 0);
assert.equal(domains.charged, 0);

// 4) Unauthenticated preview guard: if upstream returns preview:true, Store Profiler refuses to push or charge
const previewRejected = await exercise(
  "actors/evm-honeypot-token-scanner",
  { domains: ["demo.example"] },
  "ecommerce_store_profiler",
  () => ({ preview: true, _billing: { mode: "free_trial" }, domain: "demo.example" })
);
assert.equal(previewRejected.failed, true, "Preview payload must be rejected before charging");
assert.equal(previewRejected.rows.length, 0);
assert.equal(previewRejected.charged, 0);

// 5) Google Ads DE request: sends Geo Criteria ID 2276 (Germany), maps legalAdvertiserName, VIDEO, evergreen & B2B emails
const db = {
  prepare: () => ({
    bind: () => ({
      first: async () => ({
        domain: "demo.example",
        company_name: "Demo",
        emails_json: '["demo@demo.example"]',
      }),
    }),
  }),
};
let upstreamRegion = null;
async function fakeAdsRpc(url, options) {
  if (url.endsWith("SearchSuggestions")) return Response.json({});
  if (!url.endsWith("SearchCreatives")) return blocked();
  const payload = JSON.parse(new URLSearchParams(options.body).get("f.req"));
  upstreamRegion = payload[7]?.[3];
  return Response.json({
    1: [{ 1: "adv", 2: "creative", 4: 3, 12: "Demo LLC", 13: 90, 14: "demo.example" }],
  });
}
  const ads = await exercise(
  "actors/ai-web-search-rag-api",
  { domains: ["demo.example"], region: "DE" },
  "google_ads_transparency_spy",
  async (args) => spyGoogleAdsTransparency(db, args, { fetchOverride: fakeAdsRpc })
);
assert.equal(ads.failed, false);
assert.equal(upstreamRegion, 2276);
const row = ads.rows[0];
assert.deepEqual(
  [
    ads.rows.length,
    row.regionScanned,
    row.regionCode,
    row.legalAdvertiserName,
    row.format,
    row.totalDaysShown,
    row.isEvergreen60dPlus,
    row.verifiedEmails,
    ads.charged,
  ],
  [1, "DE", 2276, "Demo LLC", "VIDEO", 90, true, ["demo@demo.example"], 1]
);

// 6) Reviews Actor blocks Google Play & requires authorized records[] exports
run = {
  input: { platform: "google_play", appQuery: "Slack" },
  prices: { review_scraped: 0.00015 },
  budget: 10,
  rows: [],
  events: [],
  charged: 0,
  requested: 0,
  warnings: 0,
  errors: 0,
  failed: false,
  failMessage: "",
};
const revEntry = join(actorsRoot, "actors/solana-token-rug-checker/src/main.js");
process.argv[1] = revEntry;
await import(pathToFileURL(revEntry).href);
assert.equal(run.failed, true, "Google Play mode must fail cleanly");
assert.equal(run.charged, 0);
assert.match(run.failMessage, /robots\.txt/);

console.log("All 6 offline Astra Actor checks verified (budget gating, upstream failure, preview guard, DE Google Ads mapping & Google Play block).");
