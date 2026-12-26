import path from "node:path";
import { pathToFileURL } from "node:url";
import { Actor, log } from "apify";

const UPSTREAM_MCP_URL = process.env.BRASS_PERCH_MCP_URL || "https://brassperch.com/mcp/b2b";

async function mapConcurrent(items, concurrency, fn) {
  let idx = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      await fn(items[i], i);
    }
  });
  await Promise.all(workers);
}

export async function callBrassPerchB2b(toolName, args) {
  const apiKey = (process.env.BRASS_PERCH_API_KEY || "").trim();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerchLabs-Apify-StoreProfiler/2.0 (+https://brassperch.com/intel)",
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

async function chargeSmartPpe(preferredEvent, fallbackEvent, itemCount) {
  if (!itemCount || itemCount <= 0) return;
  const info = Actor.getChargingManager?.()?.getPricingInfo?.();
  if (!info?.isPayPerEvent) return;
  const prices = info.perEventPrices || {};
  if ("apify-default-dataset-item" in prices) return;
  const candidates = [preferredEvent, fallbackEvent, ...Object.keys(prices).filter((k) => !k.startsWith("apify-"))].filter(Boolean);
  const chosen = candidates.find((k) => typeof prices[k] === "number" && prices[k] > 0);
  if (!chosen) return;
  await Actor.charge({ eventName: chosen, count: Math.max(1, Math.round(itemCount)) });
}

const entryHref = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === entryHref) {
  await Actor.init();
  try {
    const input = (await Actor.getInput()) || {};
    const domains = [
      ...(Array.isArray(input.domains) ? input.domains : []),
      ...(input.domain ? [input.domain] : []),
    ]
      .map((s) => String(s || "").trim())
      .filter(Boolean)
      .slice(0, 1000);

    let pushed = 0;

    if (domains.length === 0 && (input.installedApp || input.platform)) {
      log.info(`Searching pre-indexed D1 e-commerce stores (installedApp='${input.installedApp || ""}', platform='${input.platform || "all"}')...`);
      const res = await callBrassPerchB2b("ecommerce_store_profiler", {
        ...(input.installedApp ? { installedApp: String(input.installedApp).trim() } : {}),
        ...(input.platform ? { platform: String(input.platform).trim() } : {}),
        limit: Math.min(100, Math.max(1, Number(input.limit || 25))),
      });
      const stores = Array.isArray(res?.stores) ? res.stores : [];
      for (const s of stores) {
        await Actor.pushData({
          domain: s.domain,
          storeName: s.storeName || s.domain,
          platform: s.platform || "shopify",
          shopifyPlus: Boolean(s.shopifyPlus),
          currency: s.currency || "USD",
          skuCountSampled: Number(s.skuCountSampled || 0),
          minPrice: Number(s.minPriceUsd || 0),
          medianPrice: Number(s.medianPriceUsd || 0),
          maxPrice: Number(s.maxPriceUsd || 0),
          installedApps: s.installedApps || [],
          agencyPitchSignals: s.agencyPitchSignals || [],
          verifiedEmails: s.verifiedEmails || [],
          phones: s.phones || [],
          socials: s.socials || {},
          mxProvider: s.mxProvider || null,
          dnsTxtVerifiedSaas: s.dnsTxtVerifiedSaas || [],
          profiledAt: new Date().toISOString(),
        });
        pushed++;
        await chargeSmartPpe("store_profiled", null, 1);
      }
    } else {
      const targets = domains.length ? domains : ["gymshark.com", "allbirds.com", "brooklinen.com"];
      log.info(`Live-profiling ${targets.length} e-commerce store(s) with 8x concurrency...`);
      await mapConcurrent(targets, 8, async (target) => {
        try {
          const s = await callBrassPerchB2b("ecommerce_store_profiler", { domain: target });
          const cat = s.catalogTelemetry || {};
          await Actor.pushData({
            domain: s.domain,
            storeName: s.storeName || s.domain,
            isEcommerce: Boolean(s.isEcommerce),
            platform: s.platform || "shopify",
            shopifyPlus: Boolean(s.shopifyPlus),
            currency: cat.currency || "USD",
            skuCountSampled: Number(cat.skuCountSampled || 0),
            inStockCount: Number(cat.inStockCount || 0),
            minPrice: Number(cat.minPrice || 0),
            medianPrice: Number(cat.medianPrice || 0),
            avgPrice: Number(cat.avgPrice || 0),
            maxPrice: Number(cat.maxPrice || 0),
            productTypes: cat.productTypes || [],
            sampleProducts: cat.sampleProducts || [],
            installedApps: s.installedAppsAndPixels || [],
            agencyPitchSignals: s.agencyPitchSignals || [],
            verifiedEmails: s.contacts?.verifiedEmails || [],
            decisionMakers: s.contacts?.decisionMakers || [],
            phones: s.contacts?.phones || [],
            socials: s.contacts?.socials || {},
            mxProvider: s.emailDeliverability?.mxProvider || null,
            dnsTxtVerifiedSaas: s.enterpriseDnsSaas || [],
            profiledAt: s.profiledAt || new Date().toISOString(),
          });
          pushed++;
          await chargeSmartPpe("store_profiled", null, 1);
        } catch (itemErr) {
          log.warning(`Skipped store '${target}': ${itemErr?.message || itemErr}`);
        }
      });
    }

    log.info(`Pushed ${pushed} e-commerce store lead profile(s).`);
  } catch (err) {
    log.error(`Store Profiler failed: ${err?.message || err}`);
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
