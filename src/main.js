import path from "node:path";
import { pathToFileURL } from "node:url";
import { Actor, log } from "apify";

const UPSTREAM_MCP_URL = process.env.BRASS_PERCH_MCP_URL || "https://brassperch.com/mcp/b2b";

export async function callUpstreamTool(toolName, args, apiKey = (process.env.BRASS_PERCH_API_KEY || "").trim()) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerchLabs-Apify-SecFundedLeads/3.3 (+https://brassperch.com/b2b)",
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

async function pushAndChargeRow(row, preferredEvent, fallbackEvent = null, billable = true) {
  const info = Actor.getChargingManager?.()?.getPricingInfo?.();
  const prices = info?.perEventPrices || {};
  if (!billable || !info?.isPayPerEvent || "apify-default-dataset-item" in prices) {
    await Actor.pushData(row);
    return { pushed: 1, charged: 0, limitReached: false };
  }
  const candidates = [preferredEvent, fallbackEvent, ...Object.keys(prices).filter((k) => !k.startsWith("apify-"))].filter(Boolean);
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
    const args = {
      daysBack: Math.min(30, Math.max(1, Number(input.daysBack || 10))),
      minAmountSoldUsd: Math.max(0, Number(input.minAmountSoldUsd ?? 100000)),
      ...(input.industry ? { industry: String(input.industry).trim() } : {}),
      excludeFunds: input.excludeFunds !== false,
      limit: Math.min(50, Math.max(1, Number(input.limit || 15))),
    };

    log.info(`Fetching newly-funded US startups from SEC EDGAR Form D (daysBack=${args.daysBack}, minSold=$${args.minAmountSoldUsd})...`);
    const res = await callUpstreamTool("newly_funded_startups", args);
    const startups = Array.isArray(res?.fundedStartups) ? res.fundedStartups : [];

    let pushed = 0;
    for (const s of startups) {
      const out = await pushAndChargeRow(
        {
          accession: s.accession,
          cik: s.cik,
          entityName: s.entityName,
          domain: s.resolvedCompany?.domain || null,
          amountSoldUsd: Number(s.amountSoldUsd || 0),
          totalOfferingUsd: Number(s.totalOfferingUsd || 0),
          isFirstSale: Boolean(s.isFirstSale),
          filingDate: s.filingDate,
          industryGroup: s.industryGroup || null,
          location: s.location || null,
          issuerPhone: s.issuerPhone || null,
          executiveOfficers: s.executiveOfficers || [],
          verifiedEmails: s.resolvedCompany?.verifiedEmails || [],
          mxProvider: s.resolvedCompany?.mxProvider || null,
          dnsTxtVerifiedSaas: s.resolvedCompany?.dnsTxtVerifiedSaas || [],
          openAtsJobsCount: Number(s.resolvedCompany?.openAtsJobsCount || 0),
          secFilingXmlUrl: s.secFilingXmlUrl,
        },
        "funded_startup_lead"
      );
      pushed += out.pushed;
      if (out.limitReached) {
        log.info("Reached buyer maximum event charge budget; stopping output cleanly.");
        break;
      }
    }

    log.info(`Pushed ${pushed} newly-funded US startup lead(s).`);
  } catch (err) {
    log.error(`Newly-Funded Startups Actor failed: ${err?.message || err}`);
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
