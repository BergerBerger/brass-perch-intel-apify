import path from "node:path";
import { pathToFileURL } from "node:url";
import { Actor, log } from "apify";

const UPSTREAM_MCP_URL = process.env.BRASS_PERCH_MCP_URL || "https://brassperch.com/mcp/b2b";

export async function callBrassPerchB2b(toolName, args) {
  const apiKey = (process.env.BRASS_PERCH_API_KEY || "").trim();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerchLabs-Apify-AppChurnLeads/3.4 (+https://brassperch.com/b2b)",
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
  if (!res.ok) throw new Error(`Upstream B2B Graph HTTP ${res.status}`);
  const rpc = await res.json();
  if (rpc?.error) throw new Error(rpc.error.message || JSON.stringify(rpc.error));
  const isErr = Boolean(rpc?.result?.isError);
  const textBlock = (rpc?.result?.content || []).find((c) => c.type === "text")?.text || "{}";
  const parsed = JSON.parse(textBlock);
  if (parsed?._billing?.mode === "free_trial" || parsed?.preview === true) {
    const err = new Error("Partner authentication required: upstream returned a free preview instead of full paid output.");
    err.isAuthOrQuotaError = true;
    throw err;
  }
  if (isErr || parsed?.error || parsed?.paymentRequired) {
    const err = new Error(parsed?.error || parsed?.reason || parsed?.message || textBlock.slice(0, 240));
    err.isAuthOrQuotaError = Boolean(parsed?.paymentRequired || /quota|trial|payment|auth/i.test(err.message));
    throw err;
  }
  return parsed;
}

function createSerialPpeCommitter() {
  let queue = Promise.resolve();
  let budgetExhausted = false;

  const resolveEventName = (preferredEvent) => {
    const mgr = Actor.getChargingManager?.();
    const info = mgr?.getPricingInfo?.();
    if (!info?.isPayPerEvent) return null;
    const prices = info.perEventPrices || {};
    if ("apify-default-dataset-item" in prices) return null;
    const candidates = [preferredEvent, ...Object.keys(prices).filter((k) => !k.startsWith("apify-"))].filter(Boolean);
    return candidates.find((k) => typeof prices[k] === "number" && prices[k] > 0) || null;
  };

  const commit = (row, preferredEvent, billable = true) => {
    const task = queue.then(async () => {
      const mgr = Actor.getChargingManager?.();
      const chosen = billable ? resolveEventName(preferredEvent) : null;
      if (!chosen) {
        await Actor.pushData(row);
        return { pushed: 1, charged: 0, limitReached: false };
      }
      if (budgetExhausted) return { pushed: 0, charged: 0, limitReached: true };

      if (typeof mgr?.calculateMaxEventChargeCountWithinLimit === "function") {
        const remaining = mgr.calculateMaxEventChargeCountWithinLimit(chosen);
        if (typeof remaining === "number" && remaining <= 0) {
          budgetExhausted = true;
          return { pushed: 0, charged: 0, limitReached: true };
        }
        await Actor.pushData(row);
        const receipt = await Actor.charge({ eventName: chosen, count: 1 });
        const remAfter = mgr.calculateMaxEventChargeCountWithinLimit(chosen);
        if (receipt?.eventChargeLimitReached || (typeof remAfter === "number" && remAfter <= 0)) {
          budgetExhausted = true;
        }
        return { pushed: 1, charged: 1, limitReached: budgetExhausted };
      }

      const receipt = await Actor.charge({ eventName: chosen, count: 1 });
      const chargedCount =
        typeof receipt?.chargedCount === "number" ? receipt.chargedCount : receipt?.eventChargeLimitReached ? 0 : 1;
      if (chargedCount <= 0) {
        budgetExhausted = true;
        return { pushed: 0, charged: 0, limitReached: true };
      }
      await Actor.pushData(row);
      if (receipt?.eventChargeLimitReached) budgetExhausted = true;
      return { pushed: 1, charged: chargedCount, limitReached: budgetExhausted };
    });
    queue = task.catch(() => {});
    return task;
  };

  return { commit, isBudgetExhausted: () => budgetExhausted };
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
    ...countries.map((cc) => fetch(`https://itunes.apple.com/${cc}/rss/customerreviews/page=1/id=${appId}/sortby=mostrecent/xml`).catch(() => null)),
  ]);
  const meta = (lookupRes && lookupRes.ok ? (await lookupRes.json().catch(() => null))?.results?.[0] : null) || {};
  const dec = (s) => String(s || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").trim();
  const reviews = [];
  for (let i = 0; i < countries.length; i++) {
    if (!feeds[i]?.ok) continue;
    const xml = await feeds[i].text().catch(() => "");
    for (const m of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/gi)) {
      const b = m[1];
      const rating = Number(b.match(/<im:rating>(\d+)<\/im:rating>/i)?.[1] ?? 0);
      if (!rating || rating > Number(args.maxRating || 5)) continue;
      const title = dec(b.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]);
      const content = dec((b.match(/<content[^>]*type=["']text["'][^>]*>([\s\S]*?)<\/content>/i) || b.match(/<content[^>]*>([\s\S]*?)<\/content>/i))?.[1]);
      reviews.push({
        country: countries[i].toUpperCase(),
        rating,
        title,
        content,
        version: dec(b.match(/<im:version>([^<]+)<\/im:version>/i)?.[1]),
        author: dec(b.match(/<author>[\s\S]*?<name>([\s\S]*?)<\/name>/i)?.[1]),
        updatedAt: dec(b.match(/<updated>([^<]+)<\/updated>/i)?.[1]),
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
    const platform = input.platform === "shopify_app" ? "shopify_app" : input.platform === "google_play" ? "google_play" : "ios";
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
    let res = null;
    try {
      res = await callBrassPerchB2b("app_churn_reviews", args);
    } catch (upErr) {
      if (upErr?.isAuthOrQuotaError || platform !== "ios") {
        throw upErr;
      }
      log.warning(`Upstream iOS RSS unavailable (${upErr?.message || upErr}); attempting direct Apple XML feed...`);
    }
    let reviews = Array.isArray(res?.reviews) ? res.reviews : [];
    if (platform === "ios" && reviews.length === 0) {
      const direct = await fetchDirectIosFallback(args);
      if (direct && direct.reviews.length > 0) {
        res = { ...res, ...direct };
        reviews = direct.reviews;
      }
    }

    const committer = createSerialPpeCommitter();
    let pushed = 0;
    for (const r of reviews) {
      if (committer.isBudgetExhausted()) break;
      const row =
        platform === "shopify_app"
          ? {
              platform: "shopify_app",
              appTarget: res?.appSlug || args.appSlug || "",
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
            }
          : {
              platform,
              appTarget: res?.appName || args.appQuery || args.appId || "",
              appId: res?.appId || null,
              averageUserRating: res?.averageUserRating ?? null,
              authorOrMerchant: r.author || "App Store User",
              rating: Number(r.rating || 5),
              country: r.country || "US",
              title: r.title || null,
              reviewText: r.content || "",
              churnSignals: r.churnSignals || [],
              storeDomain: null,
              verifiedEmails: res?.developerSupportEmails || [],
              installedApps: [],
              version: r.version || res?.currentVersion || null,
              updatedAt: r.updatedAt || new Date().toISOString(),
            };
      const out = await committer.commit(row, "review_scraped");
      pushed += out.pushed;
      if (out.limitReached) break;
    }

    log.info(`Pushed ${pushed} app review / churn lead record(s).`);
  } catch (err) {
    log.error(`App Churn Reviews Scraper failed: ${err?.message || err}`);
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
