import path from "node:path";
import { pathToFileURL } from "node:url";
import { Actor, log } from "apify";

const UPSTREAM_MCP_URL = process.env.BRASS_PERCH_MCP_URL || "https://brassperch.com/mcp/b2b";

export async function callBrassPerchB2b(toolName, args) {
  const apiKey = (process.env.BRASS_PERCH_API_KEY || "").trim();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerchLabs-Apify-ShopifyAppDetector/3.5 (+https://brassperch.com/b2b)",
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
    err.isFatalAuthError = true;
    throw err;
  }
  if (isErr || parsed?.error || parsed?.paymentRequired) {
    const err = new Error(parsed?.error || parsed?.reason || parsed?.message || textBlock.slice(0, 240));
    if (parsed?.paymentRequired) err.isFatalAuthError = true;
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
        try {
          await Actor.pushData(row);
        } catch (e) {
          e.isFatalInfraError = true;
          throw e;
        }
        return { pushed: 1, charged: 0, limitReached: false };
      }
      if (budgetExhausted) return { pushed: 0, charged: 0, limitReached: true };

      if (typeof mgr?.calculateMaxEventChargeCountWithinLimit === "function") {
        const remaining = mgr.calculateMaxEventChargeCountWithinLimit(chosen);
        if (typeof remaining === "number" && remaining <= 0) {
          budgetExhausted = true;
          return { pushed: 0, charged: 0, limitReached: true };
        }
        try {
          await Actor.pushData(row);
        } catch (e) {
          e.isFatalInfraError = true;
          throw e;
        }
        let receipt;
        try {
          receipt = await Actor.charge({ eventName: chosen, count: 1 });
        } catch (e) {
          e.isFatalInfraError = true;
          throw e;
        }
        const remAfter = mgr.calculateMaxEventChargeCountWithinLimit(chosen);
        if (receipt?.eventChargeLimitReached || (typeof remAfter === "number" && remAfter <= 0)) {
          budgetExhausted = true;
        }
        return { pushed: 1, charged: 1, limitReached: budgetExhausted };
      }

      let receipt;
      try {
        receipt = await Actor.charge({ eventName: chosen, count: 1 });
      } catch (e) {
        e.isFatalInfraError = true;
        throw e;
      }
      const chargedCount =
        typeof receipt?.chargedCount === "number" ? receipt.chargedCount : receipt?.eventChargeLimitReached ? 0 : 1;
      if (chargedCount <= 0) {
        budgetExhausted = true;
        return { pushed: 0, charged: 0, limitReached: true };
      }
      try {
        await Actor.pushData(row);
      } catch (e) {
        e.isFatalInfraError = true;
        throw e;
      }
      if (receipt?.eventChargeLimitReached) budgetExhausted = true;
      return { pushed: 1, charged: chargedCount, limitReached: budgetExhausted };
    });
    queue = task.catch(() => {});
    return task;
  };

  return { commit, isBudgetExhausted: () => budgetExhausted };
}

const DEMO_FIXTURES = [
  {
    v: 1,
    isSyntheticFixture: true,
    watchId: "demo-agency-qa",
    domain: "shop-fixture-a.example.org",
    storeName: "Synthetic Demo Store A (Theme Update Check)",
    platform: "shopify",
    status: "complete",
    installedApps: ["Gorgias Helpdesk"],
    markers: [
      {
        name: "klaviyo",
        state: "missing_confirmed",
        prior: "missing_once",
        lastPositiveAt: "2026-12-25T08:00:00Z",
        evidence: [
          { path: "/", kind: "script_host", host: "static.klaviyo.com", seen: false },
          { path: "/products/demo", kind: "script_host", host: "static.klaviyo.com", seen: false },
        ],
      },
      {
        name: "gorgias",
        state: "unchanged",
        prior: "present",
        evidence: [{ path: "/", kind: "script_host", host: "config.gorgias.chat", seen: true }],
      },
    ],
    profiledAt: new Date().toISOString(),
  },
  {
    v: 1,
    isSyntheticFixture: true,
    watchId: "demo-agency-qa",
    domain: "blocked-fixture-b.example.org",
    storeName: "Synthetic Demo Store B (Consent/Challenge Gate -> Unknown at $0)",
    platform: "shopify",
    status: "unknown",
    installedApps: [],
    markers: [
      {
        name: "recharge",
        state: "unknown",
        prior: "present",
        note: "Blocked or consent-gated check returns unknown at $0 without triggering a false missing alert.",
        evidence: [],
      },
    ],
    profiledAt: new Date().toISOString(),
  },
];

const entryHref = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === entryHref) {
  await Actor.init();
  try {
    const input = (await Actor.getInput()) || {};
    const domains = [
      ...(Array.isArray(input.domains) ? input.domains : []),
      ...(input.domain ? [input.domain] : []),
    ]
      .map((s) => String(s || "").trim())
      .filter(Boolean)
      .slice(0, 100);

    const mode = domains.length > 0
      ? "profile"
      : input.installedApp || input.platform || input.mode === "search"
        ? "search"
        : input.mode || "demo";

    const committer = createSerialPpeCommitter();
    let pushed = 0;

    if (mode === "demo") {
      log.info("Running $0 synthetic Shopify theme script-change demo fixture (pass domains[] or mode='profile' for live checks)...");
      for (const row of DEMO_FIXTURES) {
        await committer.commit(row, "store_profiled", false);
        pushed++;
      }
    } else if (mode === "search") {
      log.info(`Searching detector test set (installedApp='${input.installedApp || ""}', platform='${input.platform || "all"}')...`);
      const res = await callBrassPerchB2b("ecommerce_store_profiler", {
        ...(input.installedApp ? { installedApp: String(input.installedApp).trim() } : {}),
        ...(input.platform ? { platform: String(input.platform).trim() } : {}),
        limit: Math.min(100, Math.max(1, Number(input.limit || 25))),
      });
      const stores = Array.isArray(res?.stores) ? res.stores : [];
      for (const s of stores) {
        if (committer.isBudgetExhausted()) break;
        const out = await committer.commit(
          {
            domain: s.domain,
            storeName: s.storeName || s.domain,
            isSyntheticFixture: false,
            platform: s.platform || "shopify",
            shopifyPlus: Boolean(s.shopifyPlus),
            currency: s.currency || "USD",
            skuCountSampled: Number(s.skuCountSampled || 0),
            medianSampledPrice: Number(s.medianPriceUsd || 0),
            installedApps: s.installedApps || [],
            mxProvider: s.mxProvider || null,
            dnsTxtVerifiedSaas: s.dnsTxtVerifiedSaas || [],
            profiledAt: new Date().toISOString(),
          },
          "store_profiled"
        );
        pushed += out.pushed;
        if (out.limitReached) break;
      }
    } else {
      if (domains.length === 0) {
        throw new Error("Provide 1 to 100 storefront domains in domains[] when mode='profile'.");
      }
      log.info(`Checking ${domains.length} storefront domain(s) for visible script markers...`);
      let succeeded = 0;
      let failedCount = 0;
      let firstError = null;
      let fatalError = null;
      let idx = 0;
      const workers = Array.from({ length: Math.min(8, domains.length) }, async () => {
        while (idx < domains.length && !committer.isBudgetExhausted() && !fatalError) {
          const target = domains[idx++];
          try {
            const s = await callBrassPerchB2b("ecommerce_store_profiler", { domain: target });
            succeeded++;
            if (committer.isBudgetExhausted() || fatalError) break;
            const cat = s.catalogTelemetry || {};
            const out = await committer.commit(
              {
                domain: s.domain,
                storeName: s.storeName || s.domain,
                isSyntheticFixture: false,
                isEcommerce: Boolean(s.isEcommerce),
                platform: s.platform || "shopify",
                shopifyPlus: Boolean(s.shopifyPlus),
                currency: cat.currency || "USD",
                skuCountSampled: Number(cat.skuCountSampled || 0),
                medianSampledPrice: Number(cat.medianPrice || 0),
                installedApps: s.installedAppsAndPixels || [],
                mxProvider: s.emailDeliverability?.mxProvider || null,
                dnsTxtVerifiedSaas: s.enterpriseDnsSaas || [],
                profiledAt: s.profiledAt || new Date().toISOString(),
              },
              "store_profiled"
            );
            pushed += out.pushed;
          } catch (itemErr) {
            if (itemErr?.isFatalInfraError || itemErr?.isFatalAuthError) {
              if (!fatalError) fatalError = itemErr;
              break;
            }
            failedCount++;
            if (!firstError) firstError = itemErr?.message || String(itemErr);
            log.warning(`Skipped store '${target}': ${itemErr?.message || itemErr}`);
          }
        }
      });
      await Promise.all(workers);

      if (fatalError) throw fatalError;
      if (succeeded === 0 && failedCount > 0) {
        throw new Error(`All ${failedCount} storefront checks failed upstream: ${firstError}`);
      }
    }

    log.info(`Pushed ${pushed} storefront script-check record(s).`);
  } catch (err) {
    log.error(`Shopify App Detector failed: ${err?.message || err}`);
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
