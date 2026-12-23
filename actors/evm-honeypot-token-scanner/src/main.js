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
    log.info("Starting evm-honeypot-token-scanner (payPerEvent=" + isPayPerEvent + ")...");
    const addresses = Array.isArray(input.addresses) && input.addresses.length ? input.addresses : ["0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913"];
const chain = String(input.chain || "base").trim().toLowerCase();
for (const raw of addresses.slice(0, 100)) {
  const address = String(raw || "").trim();
  if (!address) continue;
  const res = await callBrassPerchIntel("token_verdict", { address, chain });
  await Actor.pushData({
    address,
    chain: String(res?.chain?.name || chain),
    symbol: String(res?.market?.symbol || "ERC20"),
    verdict: String(res?.verdict || "UNKNOWN"),
    riskScore: Number(res?.riskScore ?? 50),
    liquidityUsd: Number(res?.market?.totalLiquidityUsd ?? 0),
    isUpgradeableProxy: Boolean(res?.contract?.isUpgradeableProxy),
    summary: String(res?.verdictSummary || res?.verdict || "Audited"),
    warnings: Array.isArray(res?.warnings) ? res.warnings : [],
    auditedAt: new Date().toISOString(),
  });
  if (isPayPerEvent) await Actor.charge({ eventName: "evm_token_audit", count: 1 });
}
  } catch (err) {
    log.error("Execution failed: " + (err?.message || err));
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
