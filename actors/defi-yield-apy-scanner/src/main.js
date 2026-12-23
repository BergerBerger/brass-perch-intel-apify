import path from "node:path";
import { pathToFileURL } from "node:url";
import { Actor, log } from "apify";

const UPSTREAM_MCP_URL = process.env.BRASS_PERCH_MCP_URL || "https://brassperch.com/mcp/intel";

export async function callBrassPerchIntel(toolName, args) {
  const apiKey = (process.env.BRASS_PERCH_API_KEY || "").trim();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerch-Apify-Specialist/1.0 (+https://brassperch.com/intel)",
  };
  const cleanArgs = { ...args };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
    cleanArgs.apiKey = apiKey;
  }
  const res = await fetch(UPSTREAM_MCP_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: Date.now(),
      method: "tools/call",
      params: { name: toolName, arguments: cleanArgs },
    }),
  });
  if (!res.ok) throw new Error(`Upstream MCP HTTP ${res.status}`);
  const rpc = await res.json();
  if (rpc?.error) throw new Error(rpc.error.message || JSON.stringify(rpc.error));
  const isErr = Boolean(rpc?.result?.isError);
  const textBlock = (rpc?.result?.content || []).find((c) => c.type === "text")?.text || "{}";
  let parsed;
  try {
    parsed = JSON.parse(textBlock);
  } catch {
    throw new Error(textBlock.slice(0, 240));
  }
  if (isErr || parsed?.error || parsed?.paymentRequired) {
    throw new Error(parsed?.error || parsed?.reason || parsed?.message || textBlock.slice(0, 240));
  }
  return parsed;
}


const entryHref = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === entryHref) {
  await Actor.init();
  try {
    const input = (await Actor.getInput()) || {};
    const isPayPerEvent = Boolean(Actor.getChargingManager?.()?.getPricingInfo?.()?.isPayPerEvent);
    log.info("Starting defi-yield-apy-scanner (payPerEvent=" + isPayPerEvent + ")...");
    const symbol = String(input.symbol || "USDC").trim();
const chain = String(input.chain || "All").trim();
const minTvlUsd = Number.isFinite(Number(input.minTvlUsd)) ? Number(input.minTvlUsd) : 100000;
const res = await callBrassPerchIntel("defi_yields", { symbol, chain, minTvlUsd });
const pools = Array.isArray(res?.pools) ? res.pools : [];
const nowIso = new Date().toISOString();
for (const p of pools) {
  await Actor.pushData({
    project: String(p.project || "unknown"),
    chain: String(p.chain || chain),
    symbol: String(p.symbol || symbol),
    apyPct: Number(p.apyPct ?? 0),
    tvlUsd: Number(p.tvlUsd ?? 0),
    stablecoin: Boolean(p.stablecoin),
    ilRisk: String(p.ilRisk || "unknown"),
    poolId: String(p.depositUrl || p.poolId || ""),
    scannedAt: nowIso,
  });
}
if (pools.length > 0 && isPayPerEvent) {
  await Actor.charge({ eventName: "yield_scan", count: 1 });
}
  } catch (err) {
    log.error("Execution failed: " + (err?.message || err));
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
