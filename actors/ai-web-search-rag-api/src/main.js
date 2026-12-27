import path from "node:path";
import { pathToFileURL } from "node:url";
import { Actor, log } from "apify";

const UPSTREAM_MCP_URL = process.env.BRASS_PERCH_MCP_URL || "https://brassperch.com/mcp/b2b";

export async function callBrassPerchB2b(toolName, args) {
  const apiKey = (process.env.BRASS_PERCH_API_KEY || "").trim();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerchLabs-Apify-GoogleAdsSpy/3.3 (+https://brassperch.com/b2b)",
  };
  const cleanArgs = { ...args };
  delete cleanArgs.apiKey;
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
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
  if (parsed?._billing?.mode === "free_trial" || parsed?.preview === true) {
    throw new Error("Partner authentication required: upstream returned a free preview instead of full paid output.");
  }
  return parsed;
}

async function pushAndChargeRow(row, preferredEvent, billable = true) {
  const info = Actor.getChargingManager?.()?.getPricingInfo?.();
  const prices = info?.perEventPrices || {};
  if (!billable || !info?.isPayPerEvent || "apify-default-dataset-item" in prices) {
    await Actor.pushData(row);
    return { pushed: 1, charged: 0, limitReached: false };
  }
  const candidates = [preferredEvent, ...Object.keys(prices).filter((k) => !k.startsWith("apify-"))].filter(Boolean);
  const chosen = candidates.find((k) => typeof prices[k] === "number" && prices[k] > 0);
  if (!chosen) {
    await Actor.pushData(row);
    return { pushed: 1, charged: 0, limitReached: false };
  }
  const receipt = await Actor.charge({ eventName: chosen, count: 1 });
  const chargedCount =
    typeof receipt?.chargedCount === "number" ? receipt.chargedCount : receipt?.eventChargeLimitReached ? 0 : 1;
  if (chargedCount <= 0) {
    return { pushed: 0, charged: 0, limitReached: true };
  }
  await Actor.pushData(row);
  return { pushed: 1, charged: chargedCount, limitReached: Boolean(receipt?.eventChargeLimitReached) };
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
    let succeeded = 0;
    let failedCount = 0;
    let firstError = null;
    let budgetExhausted = false;
    let idx = 0;
    const workers = Array.from({ length: Math.min(8, targets.length) }, async () => {
      while (idx < targets.length && !budgetExhausted) {
        const target = targets[idx++];
        try {
          const res = await callBrassPerchB2b("google_ads_transparency_spy", {
            domain: target,
            region,
            limit,
          });
          succeeded++;
          const creatives = Array.isArray(res?.creatives) ? res.creatives : [];
          const lead = res?.companyB2bLead || res?.b2bLeadContext || {};
          const regionScanned = res?.region || region.toUpperCase();
          const evergreenCount =
            res?.evergreenWinnersCount ?? res?.evergreenWinningAdsCount ?? creatives.filter((x) => x.isEvergreenWinningAd || x.isEvergreen60dPlus || Number(x.totalDaysShown) >= 60).length;

          for (const c of creatives) {
            if (budgetExhausted) break;
            const daysShown = Number(c.totalDaysShown ?? 0);
            const isEvergreen = Boolean(c.isEvergreenWinningAd ?? c.isEvergreen60dPlus ?? daysShown >= 60);
            const row = {
              queryInput: target,
              domain: c.targetDomain || res.resolvedDomain || lead.domain || target,
              advertiserId: c.advertiserId || res.advertiserId || null,
              legalAdvertiserName: c.advertiserLegalName || c.legalAdvertiserName || res.legalAdvertiserName || null,
              advertiserCountry: res.advertiserCountry || null,
              regionScanned,
              regionCode: res?.regionCode ?? null,
              totalActiveCreativesEstimate: res.count ?? creatives.length,
              evergreenWinningAdsCount: evergreenCount,
              creativeId: c.creativeId || null,
              format: c.adFormat || c.format || null,
              firstShownAt: c.firstShownAt || null,
              lastShownAt: c.lastShownAt || null,
              totalDaysShown: daysShown,
              isEvergreen60dPlus: isEvergreen,
              previewAssetUrl: c.previewAssetUrl || null,
              transparencyUrl: c.transparencyUrl || null,
              verifiedEmails: lead.verifiedEmails || [],
              decisionMakers: lead.decisionMakers || [],
              mxProvider: lead.mxProvider || null,
              detectedTechStack: lead.dnsTxtVerifiedSaas || lead.detectedTechStack || [],
              openAtsJobsCount: lead.openAtsJobsCount ?? 0,
            };
            const out = await pushAndChargeRow(row, "ad_creative_extracted");
            totalCreatives += out.pushed;
            if (out.limitReached) {
              budgetExhausted = true;
              break;
            }
          }
        } catch (e) {
          failedCount++;
          if (!firstError) firstError = e?.message || String(e);
          log.warning(`Skipped advertiser '${target}': ${e?.message || e}`);
        }
      }
    });
    await Promise.all(workers);

    if (succeeded === 0 && failedCount > 0) {
      throw new Error(`All ${failedCount} Google Ads Transparency request(s) failed upstream: ${firstError}`);
    }

    log.info(`Pushed ${totalCreatives} Google Ads creative + B2B lead record(s).`);
  } catch (err) {
    log.error(`Google Ads Spy Actor failed: ${err?.message || err}`);
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
