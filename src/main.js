import path from "node:path";
import { pathToFileURL } from "node:url";
import { Actor, log } from "apify";

const UPSTREAM_MCP_URL = process.env.BRASS_PERCH_MCP_URL || "https://brassperch.com/mcp/b2b";

export async function callUpstreamTool(toolName, args, apiKey = (process.env.BRASS_PERCH_API_KEY || "").trim()) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerchLabs-Apify-SecFormD/3.5 (+https://brassperch.com/b2b)",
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
  if (isErr || parsed?.error || parsed?.paymentRequired) {
    throw new Error(parsed?.error || parsed?.reason || parsed?.message || textBlock.slice(0, 240));
  }
  if (parsed?._billing?.mode === "free_trial" || parsed?.preview === true) {
    throw new Error("Partner authentication required: upstream returned a free preview instead of full paid output.");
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

const entryHref = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === entryHref) {
  await Actor.init();
  try {
    const input = (await Actor.getInput()) || {};
    const args = {
      daysBack: Math.min(30, Math.max(1, Number(input.daysBack || 7))),
      minAmountSoldUsd: Math.max(0, Number(input.minAmountSoldUsd ?? 1000000)),
      newOnly: input.newOnly === true,
      includeAmendments: input.newOnly === true ? false : input.includeAmendments !== false,
      ...(input.industry ? { industry: String(input.industry).trim() } : {}),
      excludeFunds: input.excludeFunds !== false,
      enrichDomains: false,
      limit: Math.min(50, Math.max(1, Number(input.limit || 15))),
    };

    log.info(`Fetching SEC EDGAR Form D notices (daysBack=${args.daysBack}, minAmountSoldUsd=$${args.minAmountSoldUsd}, newOnly=${args.newOnly})...`);
    const res = await callUpstreamTool("newly_funded_startups", args);
    const startups = Array.isArray(res?.fundedStartups) ? res.fundedStartups : [];

    const committer = createSerialPpeCommitter();
    const seenAccessions = new Set();
    let pushed = 0;
    for (const s of startups) {
      if (committer.isBudgetExhausted()) break;
      const acc = String(s.accession || "").trim();
      if (!acc || seenAccessions.has(acc)) continue;
      seenAccessions.add(acc);
      const formType = s.formType === "D/A" ? "D/A" : "D";
      const out = await committer.commit(
        {
          accession: acc,
          cik: s.cik || null,
          entityName: s.entityName,
          formType,
          isAmendment: formType === "D/A",
          filingDate: s.filingDate || null,
          dateOfFirstSale: s.dateOfFirstSale || null,
          amountSoldUsd: Number(s.amountSoldUsd || 0),
          totalOfferingUsd: s.isIndefiniteOffering ? null : Number(s.totalOfferingUsd ?? 0),
          isIndefiniteOffering: Boolean(s.isIndefiniteOffering),
          industryGroup: s.industryGroup || null,
          location: s.location || null,
          secFilingXmlUrl: s.secFilingXmlUrl || null,
        },
        "funded_startup_lead"
      );
      pushed += out.pushed;
      if (out.limitReached) break;
    }

    log.info(`Pushed ${pushed} deduplicated SEC Form D filing record(s) (newestCoveredFilingDate=${res?.newestCoveredFilingDate || "n/a"}).`);
  } catch (err) {
    log.error(`SEC Form D Filings Actor failed: ${err?.message || err}`);
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
