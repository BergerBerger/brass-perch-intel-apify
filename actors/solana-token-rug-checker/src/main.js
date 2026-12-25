import path from "node:path";
import { pathToFileURL } from "node:url";
import { Actor, log } from "apify";

const UPSTREAM_MCP_URL = process.env.BRASS_PERCH_MCP_URL || "https://brassperch.com/mcp/intel";

export async function callBrassPerchB2b(toolName, args) {
  const apiKey = (process.env.BRASS_PERCH_API_KEY || "").trim();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerchLabs-Apify-AppChurnLeads/2.0 (+https://brassperch.com/intel)",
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
  if (!res.ok) throw new Error(`Upstream B2B Graph HTTP ${res.status}`);
  const rpc = await res.json();
  if (rpc?.error) throw new Error(rpc.error.message || JSON.stringify(rpc.error));
  const isErr = Boolean(rpc?.result?.isError);
  const textBlock = (rpc?.result?.content || []).find((c) => c.type === "text")?.text || "{}";
  const parsed = JSON.parse(textBlock);
  if (isErr || parsed?.error || parsed?.paymentRequired) {
    throw new Error(parsed?.error || parsed?.reason || parsed?.message || textBlock.slice(0, 240));
  }
  return parsed;
}

async function chargeSmartPpe(preferredEvent, fallbackEvent, itemCount, targetPricePerItemUsd) {
  if (!itemCount || itemCount <= 0) return;
  const info = Actor.getChargingManager?.()?.getPricingInfo?.();
  if (!info?.isPayPerEvent) return;
  const prices = info.perEventPrices || {};
  if ("apify-default-dataset-item" in prices) return;
  const candidates = [preferredEvent, fallbackEvent, ...Object.keys(prices).filter((k) => !k.startsWith("apify-"))].filter(Boolean);
  const chosen = candidates.find((k) => typeof prices[k] === "number" && prices[k] > 0);
  if (!chosen) return;
  const unitPrice = prices[chosen] || targetPricePerItemUsd;
  const count = Math.max(1, Math.round((itemCount * targetPricePerItemUsd) / unitPrice));
  await Actor.charge({ eventName: chosen, count });
}

const entryHref = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === entryHref) {
  await Actor.init();
  try {
    const input = (await Actor.getInput()) || {};
    const platform = input.platform === "shopify_app" ? "shopify_app" : "ios";
    const limit = Math.min(100, Math.max(1, Number(input.limit || 25)));
    const args = {
      platform,
      ...(input.appId ? { appId: String(input.appId).trim() } : {}),
      ...(input.appQuery ? { appQuery: String(input.appQuery).trim() } : { appQuery: "ChatGPT" }),
      ...(input.appSlug ? { appSlug: String(input.appSlug).trim() } : {}),
      countries: String(input.countries || "us,gb,ca").trim(),
      maxRating: Math.min(5, Math.max(1, Number(input.maxRating || (platform === "shopify_app" ? 2 : 5)))),
      resolveLeads: input.resolveLeads !== false,
      limit,
    };

    log.info(`Scraping ${platform} reviews & churn signals (limit=${limit}, maxRating=${args.maxRating})...`);
    const res = await callBrassPerchB2b("app_churn_reviews", args);
    const reviews = Array.isArray(res?.reviews) ? res.reviews : [];

    let pushed = 0;
    for (const r of reviews) {
      if (platform === "shopify_app") {
        await Actor.pushData({
          platform: "shopify_app",
          appTarget: res.appSlug || args.appSlug || "",
          authorOrMerchant: r.merchantName || "Merchant",
          rating: Number(r.rating || 1),
          country: null,
          title: r.tenureOnApp || null,
          reviewText: r.reviewText || "",
          churnSignals: r.churnSignals || [],
          storeDomain: r.resolvedLead?.storeDomain || null,
          verifiedEmails: r.resolvedLead?.verifiedEmails || [],
          installedApps: r.resolvedLead?.installedApps || [],
          skuCountSampled: r.resolvedLead?.skuCountSampled ?? null,
          medianPrice: r.resolvedLead?.medianPrice ?? null,
          version: null,
          updatedAt: new Date().toISOString(),
        });
      } else {
        await Actor.pushData({
          platform: "ios",
          appTarget: res.appName || args.appQuery || args.appId || "",
          appId: res.appId || null,
          averageUserRating: res.averageUserRating ?? null,
          authorOrMerchant: r.author || "App Store User",
          rating: Number(r.rating || 5),
          country: r.country || "US",
          title: r.title || null,
          reviewText: r.content || "",
          churnSignals: r.churnSignals || [],
          storeDomain: null,
          verifiedEmails: [],
          installedApps: [],
          version: r.version || res.currentVersion || null,
          updatedAt: r.updatedAt || new Date().toISOString(),
        });
      }
      pushed++;
    }

    log.info(`Pushed ${pushed} app review / churn lead record(s).`);
    await chargeSmartPpe("review_scraped", "solana_token_audit", pushed, 0.0004);
  } catch (err) {
    log.error(`App Churn Reviews Scraper failed: ${err?.message || err}`);
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
