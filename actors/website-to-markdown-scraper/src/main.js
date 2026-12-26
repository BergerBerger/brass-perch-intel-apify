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
    "User-Agent": "BrassPerchLabs-Apify-DomainEnricher/2.0 (+https://brassperch.com/intel)",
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
    const rawList = [
      ...(Array.isArray(input.domains) ? input.domains : []),
      ...(Array.isArray(input.urls) ? input.urls : []),
      ...(input.domain ? [input.domain] : []),
      ...(input.url ? [input.url] : []),
    ]
      .map((s) => String(s || "").trim())
      .filter(Boolean);
    const targets = [...new Set(rawList.length ? rawList : ["linear.app", "posthog.com", "supabase.com"])].slice(0, 1000);

    log.info(`Enriching ${targets.length} B2B domain(s) with 8x concurrency (contacts + decisionMakers + cfemail + DoH MX/TXT SaaS stack)...`);
    let pushed = 0;

    await mapConcurrent(targets, 8, async (target) => {
      try {
        const d = await callBrassPerchB2b("b2b_domain_enrich", { domain: target });
        await Actor.pushData({
          domain: d.domain,
          companyName: d.companyName || d.domain,
          primaryEmail: d.contacts?.primaryEmail || null,
          verifiedEmails: d.contacts?.verifiedEmails || [],
          emailCount: d.contacts?.emailCount ?? 0,
          decisionMakers: d.contacts?.decisionMakers || [],
          phones: d.contacts?.phones || [],
          socials: d.contacts?.socials || {},
          deliverableMx: Boolean(d.emailDeliverability?.deliverableMx),
          mxProvider: d.emailDeliverability?.mxProvider || null,
          mxRecords: d.emailDeliverability?.mxRecords || [],
          hasSpf: Boolean(d.emailDeliverability?.hasSpf),
          hasDmarc: Boolean(d.emailDeliverability?.hasDmarc),
          dnsTxtVerifiedSaas: d.enterpriseTechStack?.dnsTxtVerifiedSaas || [],
          frontendAndAnalytics: d.enterpriseTechStack?.frontendAndAnalytics || [],
          stackAddedSinceLastScan: d.enterpriseTechStack?.stackAddedSinceLastScan || [],
          stackRemovedSinceLastScan: d.enterpriseTechStack?.stackRemovedSinceLastScan || [],
          atsBoard: d.detectedAtsBoard?.boardKey || null,
          country: d.country || null,
          pagesCrawled: d.pagesCrawled || 1,
          title: d.title || "",
          description: d.description || "",
          markdown: d.markdownPreview || "",
          url: `https://${d.domain}/`,
          enrichedAt: d.enrichedAt || new Date().toISOString(),
        });
        pushed++;
        await chargeSmartPpe("domain_enriched", null, 1);
      } catch (itemErr) {
        log.warning(`Skipped '${target}': ${itemErr?.message || itemErr}`);
      }
    });

    log.info(`Enriched and pushed ${pushed} B2B domain record(s).`);
  } catch (err) {
    log.error(`B2B Domain Enricher failed: ${err?.message || err}`);
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
