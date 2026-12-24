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
    const rawList = Array.isArray(input.wallets) && input.wallets.length
      ? input.wallets
      : ["0x18233D560c5C5c49888a8f34c70B2a6953CdFE8e"];
    const wallets = rawList.map((w) => String(w || "").trim()).filter(Boolean).slice(0, 100);
    log.info(`Scanning ${wallets.length} wallet(s) (payPerEvent=${isPayPerEvent})...`);
    for (const wallet of wallets) {
      const res = await callBrassPerchIntel("wallet_portfolio", { address: wallet });
      const nonZero = Array.isArray(res?.nonZeroAssets) ? res.nonZeroAssets : [];
      const chains = Array.isArray(res?.chains) ? res.chains : [];
      const top = nonZero[0];
      const topAsset = top ? `${top.symbol} (${top.chain || res?.network || ""}): $${Number(top.valueUsd ?? 0).toFixed(2)}` : "None ($0.00)";
      await Actor.pushData({
        wallet: String(res?.wallet || res?.address || wallet),
        networkFamily: /^0x[0-9a-fA-F]{40}$/.test(wallet) ? "evm" : "solana",
        totalValueUsd: Number(res?.totalValueUsd ?? res?.totalUsd ?? 0),
        nonZeroAssetCount: nonZero.length,
        topAsset,
        nonZeroAssets: nonZero,
        chains,
        scannedAt: new Date().toISOString(),
      });
      if (isPayPerEvent) {
        await Actor.charge({ eventName: "wallet_scanned", count: 1 });
      }
    }
  } catch (err) {
    log.error("Execution failed: " + (err?.message || err));
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
