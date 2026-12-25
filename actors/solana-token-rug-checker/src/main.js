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

function classifyLocalChurn(text) {
  const s = String(text || "").toLowerCase();
  const out = [];
  if (/price|pricing|expensive|overpay|cost|charge|billing|fee|hike|increase|refund|doubled|subscription/i.test(s)) out.push("pricing_complaint");
  if (/crash|bug|broken|slow|freeze|error|doesn't work|not working/i.test(s)) out.push("bug_or_reliability");
  if (/support|customer service|no response|ignored|unhelpful/i.test(s)) out.push("support_failure");
  if (/switched to|moving to|alternative|cancel|uninstalled|leaving/i.test(s)) out.push("active_churn_intent");
  return out;
}

export async function fetchDirectIosFallback(args) {
  const KNOWN = { chatgpt: "6448311069", slack: "618783545", shopify: "371294472", duolingo: "570060128", spotify: "324684580", whatsapp: "310633997", tiktok: "835599320", uber: "368677368", claude: "6473753684", discord: "985746746" };
  const countries = String(args.countries || "us,gb,ca").split(",").map((c) => c.trim().toLowerCase()).filter((c) => /^[a-z]{2}$/.test(c)).slice(0, 5);
  if (!countries.length) countries.push("us");
  let appId = String(args.appId || "").trim();
  const qNorm = String(args.appQuery || "").trim().toLowerCase();
  if (!appId && KNOWN[qNorm]) appId = KNOWN[qNorm];
  if (!appId && args.appQuery) {
    const sr = await fetch(`https://itunes.apple.com/search?term=${encodeURIComponent(args.appQuery)}&country=${countries[0]}&entity=software&limit=5`);
    if (sr.ok) {
      const sj = await sr.json().catch(() => null);
      const list = Array.isArray(sj?.results) ? sj.results : [];
      list.sort((a, b) => Number(b?.userRatingCount || 0) - Number(a?.userRatingCount || 0));
      appId = String(list[0]?.trackId || "");
    }
  }
  if (!/^\d{5,15}$/.test(appId)) return null;
  const [lookupRes, ...feeds] = await Promise.all([
    fetch(`https://itunes.apple.com/lookup?id=${appId}&country=${countries[0]}`).catch(() => null),
    ...countries.map((cc) => fetch(`https://itunes.apple.com/${cc}/rss/customerreviews/page=1/id=${appId}/sortby=mostrecent/json`).catch(() => null)),
  ]);
  const meta = (lookupRes && lookupRes.ok ? (await lookupRes.json().catch(() => null))?.results?.[0] : null) || {};
  const reviews = [];
  for (let i = 0; i < countries.length; i++) {
    if (!feeds[i]?.ok) continue;
    const fj = await feeds[i].json().catch(() => null);
    for (const e of Array.isArray(fj?.feed?.entry) ? fj.feed.entry : []) {
      const rating = Number(e?.["im:rating"]?.label ?? 0);
      if (!rating || rating > Number(args.maxRating || 5)) continue;
      const title = String(e?.title?.label || "");
      const content = String(e?.content?.label || "");
      reviews.push({
        country: countries[i].toUpperCase(),
        rating,
        title,
        content,
        version: String(e?.["im:version"]?.label || ""),
        author: String(e?.author?.name?.label || ""),
        updatedAt: String(e?.updated?.label || ""),
        churnSignals: classifyLocalChurn(`${title} ${content}`),
      });
      if (reviews.length >= Number(args.limit || 25)) break;
    }
    if (reviews.length >= Number(args.limit || 25)) break;
  }
  return { appId, appName: meta.trackName || args.appQuery || appId, averageUserRating: meta.averageUserRating ?? null, currentVersion: meta.version || null, reviews };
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
    let res = await callBrassPerchB2b("app_churn_reviews", args).catch(() => null);
    let reviews = Array.isArray(res?.reviews) ? res.reviews : [];
    if (platform === "ios" && reviews.length === 0) {
      const direct = await fetchDirectIosFallback(args);
      if (direct && direct.reviews.length > 0) {
        res = { ...res, ...direct };
        reviews = direct.reviews;
      }
    }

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
