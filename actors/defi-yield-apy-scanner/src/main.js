import path from "node:path";
import { pathToFileURL } from "node:url";
import { Actor, log } from "apify";

const UPSTREAM_MCP_URL = process.env.BRASS_PERCH_MCP_URL || "https://brassperch.com/mcp/b2b";

export async function callBrassPerchB2b(toolName, args) {
  const apiKey = (process.env.BRASS_PERCH_API_KEY || "").trim();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerchLabs-Apify-B2B/3.4 (+https://brassperch.com/b2b)",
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

    const committer = createSerialPpeCommitter();
    let pushed = 0;
    const generatedAt = new Date().toISOString();
    if (mode === "hiring_signals") {
      const companies = Array.isArray(res?.hiringCompanies) ? res.hiringCompanies : [];
      for (const c of companies) {
        if (committer.isBudgetExhausted()) break;
        const earliestSampleSeen =
          (c.sampleRoles || []).map((r) => r?.firstSeenAt).filter(Boolean).sort()[0] || null;
        const out = await committer.commit(
          {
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
            firstSeenAt: c.latestFirstSeenAt || c.firstSeenAt || earliestSampleSeen,
            generatedAt,
          },
          "job_scraped"
        );
        pushed += out.pushed;
        if (out.limitReached) break;
      }
    } else {
      const jobs = Array.isArray(res?.jobs) ? res.jobs : [];
      for (const j of jobs) {
        if (committer.isBudgetExhausted()) break;
        const out = await committer.commit(
          {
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
            firstSeenAt: j.firstSeenAt || null,
            generatedAt,
          },
          "job_scraped"
        );
        pushed += out.pushed;
        if (out.limitReached) break;
      }
    }

    log.info(`Pushed ${pushed} verified ATS B2B record(s) to dataset.`);
  } catch (err) {
    log.error(`ATS Jobs Actor failed: ${err?.message || err}`);
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
