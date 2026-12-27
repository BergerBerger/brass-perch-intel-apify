import path from "node:path";
import { pathToFileURL } from "node:url";
import { Actor, log } from "apify";

export async function callBrassPerchB2b(toolName, args) {
  const UPSTREAM_MCP_URL = process.env.BRASS_PERCH_MCP_URL || "https://brassperch.com/mcp/b2b";
  const apiKey = (process.env.BRASS_PERCH_API_KEY || "").trim();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerchLabs-Apify-AuthorizedReviews/3.5",
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };
  const cleanArgs = { ...args };
  delete cleanArgs.apiKey;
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
  if (!res.ok) throw new Error(`Upstream HTTP ${res.status}`);
  const rpc = await res.json();
  if (rpc?.error) throw new Error(rpc.error.message || JSON.stringify(rpc.error));
  const textBlock = (rpc?.result?.content || []).find((c) => c.type === "text")?.text || "{}";
  return JSON.parse(textBlock);
}

function classifyIssueThemes(text) {
  const s = String(text || "").toLowerCase();
  const out = [];
  if (/price|pricing|expensive|overpay|cost|charge|billing|fee|hike|increase|refund|doubled|subscription/i.test(s)) out.push("pricing_complaint");
  if (/crash|bug|broken|slow|freeze|error|doesn't work|not working/i.test(s)) out.push("bug_or_reliability");
  if (/support|customer service|no response|ignored|unhelpful/i.test(s)) out.push("support_failure");
  if (/switched to|moving to|alternative|cancel|uninstalled|leaving/i.test(s)) out.push("active_churn_intent");
  return out;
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

const entryHref = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === entryHref) {
  await Actor.init();
  try {
    const input = (await Actor.getInput()) || {};
    if (String(input.platform || "").toLowerCase() === "google_play") {
      throw new Error("Google Play review scraping is disabled (disallowed by play.google.com/robots.txt). Supply authorized export objects in records[].");
    }
    const records = Array.isArray(input.records) ? input.records : null;
    if (!records || records.length === 0) {
      throw new Error(
        "Third-party app store scraping is paused. Pass your own authorized review export array in input.records[] ({ id, rating, title, content, updatedAt })."
      );
    }

    const maxRating = Math.min(5, Math.max(1, Number(input.maxRating || 5)));
    const limit = Math.min(1000, Math.max(1, Number(input.limit || 100)));
    const committer = createSerialPpeCommitter();
    let pushed = 0;

    for (let i = 0; i < records.length && pushed < limit; i++) {
      if (committer.isBudgetExhausted()) break;
      const rec = records[i] || {};
      const rating = rec.rating !== undefined && rec.rating !== null ? Number(rec.rating) : null;
      if (rating !== null && rating > maxRating) continue;
      const title = rec.title ? String(rec.title) : null;
      const reviewText = String(rec.content || rec.reviewText || rec.text || "");
      const out = await committer.commit(
        {
          reviewId: String(rec.reviewId || rec.id || `rev-${i + 1}`),
          rating,
          title,
          reviewText,
          issueThemes: classifyIssueThemes(`${title || ""} ${reviewText}`),
          updatedAt: rec.updatedAt ? String(rec.updatedAt) : null,
        },
        "review_scraped"
      );
      pushed += out.pushed;
      if (out.limitReached) break;
    }

    log.info(`Analyzed and pushed ${pushed} authorized review export record(s).`);
  } catch (err) {
    log.error(`Authorized Review Issue Trends failed: ${err?.message || err}`);
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
