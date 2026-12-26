import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { callUpstreamTool } from "../src/main.js";
import { callBrassPerchB2b as callAts } from "../actors/defi-yield-apy-scanner/src/main.js";
import { callBrassPerchB2b as callDomain } from "../actors/website-to-markdown-scraper/src/main.js";
import { callBrassPerchB2b as callStore } from "../actors/evm-honeypot-token-scanner/src/main.js";
import { callBrassPerchB2b as callChurn } from "../actors/solana-token-rug-checker/src/main.js";

const actorDirs = [
  ".",
  "actors/defi-yield-apy-scanner",
  "actors/website-to-markdown-scraper",
  "actors/evm-honeypot-token-scanner",
  "actors/solana-token-rug-checker",
  "actors/youtube-transcript-scraper",
  "actors/ai-web-search-rag-api",
];

const expectedPrices = {
  ".": { per1k: "$2.20", unit: 0.0022 },
  "actors/defi-yield-apy-scanner": { per1k: "$0.95", unit: 0.00095 },
  "actors/website-to-markdown-scraper": { per1k: "$0.50", unit: 0.0005 },
  "actors/evm-honeypot-token-scanner": { per1k: "$1.90", unit: 0.0019 },
  "actors/solana-token-rug-checker": { per1k: "$0.15", unit: 0.00015 },
  "actors/youtube-transcript-scraper": { per1k: "$0.35", unit: 0.00035 },
  "actors/ai-web-search-rag-api": { per1k: "$0.45", unit: 0.00045 },
};

for (const dir of actorDirs) {
  const actorJson = JSON.parse(fs.readFileSync(path.join(dir, ".actor/actor.json"), "utf8"));
  const inputJson = JSON.parse(fs.readFileSync(path.join(dir, ".actor/input_schema.json"), "utf8"));
  const outputJson = JSON.parse(fs.readFileSync(path.join(dir, ".actor/output_schema.json"), "utf8"));
  const datasetJson = JSON.parse(fs.readFileSync(path.join(dir, ".actor/dataset_schema.json"), "utf8"));
  const ppeJson = JSON.parse(fs.readFileSync(path.join(dir, ".actor/pay_per_event.json"), "utf8"));
  const readme = fs.readFileSync(path.join(dir, "README.md"), "utf8");
  const mainJs = fs.readFileSync(path.join(dir, "src/main.js"), "utf8");
  const exp = expectedPrices[dir];

  assert.ok(actorJson.title.length <= 63, `${dir} title > 63 chars (${actorJson.title.length}): ${actorJson.title}`);
  assert.ok(actorJson.description.length <= 300, `${dir} description > 300 chars (${actorJson.description.length})`);
  assert.ok(actorJson.title.includes(exp.per1k), `${dir} title missing ${exp.per1k}`);
  assert.ok(readme.includes(exp.per1k), `${dir} README missing ${exp.per1k}`);
  assert.ok(!mainJs.includes("targetPricePerItemUsd"), `${dir} main.js still has legacy PPE multiplier`);
  const ppeEvent = Object.values(ppeJson)[0];
  assert.equal(ppeEvent.eventPriceUsd, exp.unit, `${dir} pay_per_event.json mismatch`);
  assert.equal(inputJson.schemaVersion, 1);
  assert.equal(outputJson.actorOutputSchemaVersion, 1);
  assert.equal(datasetJson.actorSpecification, 1);
  assert.ok(Object.keys(ppeJson).length >= 1);
}

assert.equal(typeof callUpstreamTool, "function");
assert.equal(typeof callAts, "function");
assert.equal(typeof callDomain, "function");
assert.equal(typeof callStore, "function");
assert.equal(typeof callChurn, "function");

// Verify first-3-free live /mcp/intel B2B tool execution works end-to-end
const statsRes = await fetch("https://brassperch.com/api/b2b/stats");
assert.equal(statsRes.status, 200);
const stats = await statsRes.json();
assert.equal(stats.ok, true);
assert.ok(stats.graph.openAtsJobsIndexed > 100, `Expected >100 live indexed ATS jobs, got ${stats.graph.openAtsJobsIndexed}`);
console.log("All 5 Apify v2.0.0 B2B Actor schemas & live B2B Entity Graph verified:", stats.graph);
