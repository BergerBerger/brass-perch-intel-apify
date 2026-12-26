import path from "node:path";
import { pathToFileURL } from "node:url";
import { Actor, log } from "apify";

const UPSTREAM_MCP_URL = process.env.BRASS_PERCH_MCP_URL || "https://brassperch.com/mcp/b2b";

export async function callBrassPerchB2b(toolName, args) {
  const apiKey = (process.env.BRASS_PERCH_API_KEY || "").trim();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerchLabs-Apify-GoogleAdsSpy/3.2 (+https://brassperch.com/b2b)",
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
  const parsed = JSON.parse(textBlock);
  if (isErr || parsed?.error || parsed?.paymentRequired) {
    throw new Error(parsed?.error || parsed?.reason || parsed?.message || textBlock.slice(0, 240));
  }
  return parsed;
}

async function chargeSmartPpe(preferredEvent, itemCount) {
  if (!itemCount || itemCount <= 0) return;
  const info = Actor.getChargingManager?.()?.getPricingInfo?.();
  if (!info?.isPayPerEvent) return;
  const prices = info.perEventPrices || {};
  if ("apify-default-dataset-item" in prices) return;
  const candidates = [preferredEvent, ...Object.keys(prices).filter((k) => !k.startsWith("apify-"))].filter(Boolean);
  const chosen = candidates.find((k) => typeof prices[k] === "number" && prices[k] > 0);
  if (!chosen) return;
  await Actor.charge({ eventName: chosen, count: Math.max(1, Math.round(itemCount)) });
}

const entryHref = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === entryHref) {
  await Actor.init();
  try {
    const input = (await Actor.getInput()) || {};
    const rawDomains = [
      ...(Array.isArray(input.domains) ? input.domains : []),
      ...(input.domain ? [input.domain] : []),
      ...(input.query ? [input.query] : []),
    ]
      .map((s) => String(s || "").trim())
      .filter(Boolean);
    const targets = [...new Set(rawDomains.length ? rawDomains : ["stripe.com"])].slice(0, 1000);
    const region = String(input.region || "US").trim();
    const limit = Math.max(1, Math.min(40, Number(input.limitPerDomain || input.limit || 15)));

    log.info(`Scanning Google Ads Transparency Center + B2B Leads for ${targets.length} advertiser(s) (region=${region}, 8x concurrency)...`);
    let totalCreatives = 0;
    let idx = 0;
    const workers = Array.from({ length: Math.min(8, targets.length) }, async () => {
      while (idx < targets.length) {
        const target = targets[idx++];
        try {
          const res = await callBrassPerchB2b("google_ads_transparency_spy", {
            domain: target,
            region,
            limit,
          });
          const creatives = Array.isArray(res?.creatives) ? res.creatives : [];
          const lead = res?.b2bLeadContext || {};
          if (creatives.length > 0) {
            const rows = creatives.map((c) => ({
              queryInput: target,
              domain: res.resolvedDomain || target,
              advertiserId: res.advertiserId || c.advertiserId || null,
              legalAdvertiserName: res.legalAdvertiserName || c.legalAdvertiserName || null,
              advertiserCountry: res.advertiserCountry || null,
              regionScanned: res.region || region,
              totalActiveCreativesEstimate: res.totalActiveCreativesEstimate ?? creatives.length,
              evergreenWinningAdsCount: res.evergreenWinningAdsCount ?? 0,
              creativeId: c.creativeId || null,
              format: c.format || null,
              firstShownAt: c.firstShownAt || null,
              lastShownAt: c.lastShownAt || null,
              totalDaysShown: c.totalDaysShown ?? 0,
              isEvergreen60dPlus: Boolean(c.isEvergreen60dPlus),
              previewAssetUrl: c.previewAssetUrl || null,
              transparencyUrl: c.transparencyUrl || res.transparencyCenterUrl || null,
              verifiedEmails: lead.verifiedEmails || [],
              decisionMakers: lead.decisionMakers || [],
              mxProvider: lead.mxProvider || null,
              detectedTechStack: lead.detectedTechStack || [],
              openAtsJobsCount: lead.openAtsJobsCount ?? 0,
            }));
            await Actor.pushData(rows);
            totalCreatives += rows.length;
            await chargeSmartPpe("ad_creative_extracted", rows.length);
          }
        } catch (e) {
          log.warning(`Skipped advertiser '${target}': ${e?.message || e}`);
        }
      }
    });
    await Promise.all(workers);
    log.info(`Pushed ${totalCreatives} Google Ads creative + B2B lead record(s).`);
  } catch (err) {
    log.error(`Google Ads Spy Actor failed: ${err?.message || err}`);
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
