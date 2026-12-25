import path from "node:path";
import { pathToFileURL } from "node:url";
import { Actor, log } from "apify";

const UPSTREAM_MCP_URL = process.env.BRASS_PERCH_MCP_URL || "https://brassperch.com/mcp/intel";

export async function callBrassPerchB2b(toolName, args) {
  const apiKey = (process.env.BRASS_PERCH_API_KEY || "").trim();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerchLabs-Apify-B2B/2.0 (+https://brassperch.com/intel)",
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
    const mode = input.mode === "hiring_signals" ? "hiring_signals" : "jobs";
    const limit = Math.min(100, Math.max(1, Number(input.limit || 25)));
    const args = {
      ...(input.query ? { query: String(input.query).trim() } : {}),
      ...(input.techSkill ? { techSkill: String(input.techSkill).trim() } : {}),
      ...(Array.isArray(input.boards) && input.boards.length ? { boards: input.boards } : {}),
      ...(input.remoteOnly === true ? { remoteOnly: true } : {}),
      ...(Number(input.minSalaryUsd) > 0 ? { minSalaryUsd: Number(input.minSalaryUsd) } : {}),
      ...(Number(input.postedWithinHours) > 0 ? { postedWithinHours: Number(input.postedWithinHours) } : {}),
      mode,
      limit,
    };

    log.info(`Querying Brass Perch Longitudinal Cross-ATS Graph (mode=${mode}, limit=${limit})...`);
    const res = await callBrassPerchB2b("ats_jobs_search", args);

    let pushed = 0;
    if (mode === "hiring_signals") {
      const companies = Array.isArray(res?.hiringCompanies) ? res.hiringCompanies : [];
      for (const c of companies) {
        await Actor.pushData({
          recordType: "hiring_signal",
          companyName: c.companyName,
          domain: c.domain || null,
          atsProvider: c.atsProvider,
          boardKey: c.boardKey,
          title: `${c.matchedOpenRolesCount} open roles (${c.remoteRolesCount} remote)`,
          department: null,
          location: c.remoteRolesCount > 0 ? "Remote & Hybrid" : "On-site",
          isRemote: c.remoteRolesCount > 0,
          salaryMinUsd: null,
          salaryMaxUsd: c.highestSalaryMaxUsd ?? null,
          techKeywords: c.detectedTechStackInJobs || [],
          verifiedEmails: c.verifiedEmails || [],
          dnsTxtVerifiedSaas: c.dnsTxtVerifiedSaas || [],
          mxProvider: c.mxProvider || null,
          sampleRoles: c.sampleRoles || [],
          url: c.sampleRoles?.[0]?.url || (c.domain ? `https://${c.domain}` : ""),
          firstSeenAt: new Date().toISOString(),
        });
        pushed++;
      }
    } else {
      const jobs = Array.isArray(res?.jobs) ? res.jobs : [];
      for (const j of jobs) {
        await Actor.pushData({
          recordType: "job",
          jobId: j.jobId,
          companyName: j.companyName,
          domain: j.domain || null,
          atsProvider: j.atsProvider,
          title: j.title,
          department: j.department || null,
          location: j.location || "Unspecified",
          isRemote: Boolean(j.isRemote),
          employmentType: j.employmentType || "FullTime",
          salaryMinUsd: j.salaryMinUsd ?? null,
          salaryMaxUsd: j.salaryMaxUsd ?? null,
          techKeywords: j.techKeywords || [],
          verifiedEmails: j.companyContacts?.verifiedEmails || [],
          dnsTxtVerifiedSaas: j.companyContacts?.dnsTxtVerifiedSaas || [],
          mxProvider: j.companyContacts?.mxProvider || null,
          snippet: j.snippet || "",
          url: j.url,
          firstSeenAt: j.firstSeenAt || new Date().toISOString(),
        });
        pushed++;
      }
    }

    log.info(`Pushed ${pushed} verified ATS B2B record(s) to dataset.`);
    await chargeSmartPpe("job_scraped", "yield_scan", pushed, 0.0018);
  } catch (err) {
    log.error(`ATS Jobs Actor failed: ${err?.message || err}`);
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
