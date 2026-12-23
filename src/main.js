import path from "node:path";
import { pathToFileURL } from "node:url";
import { Actor, log } from "apify";

const UPSTREAM_MCP_URL = process.env.BRASS_PERCH_MCP_URL || "https://brassperch.com/mcp/intel";
const UPSTREAM_API_KEY = (process.env.BRASS_PERCH_API_KEY || "").trim();

const VALID_TOOLS = new Set([
  "token_verdict",
  "defi_yields",
  "web_search",
  "url_extract",
  "wallet_portfolio",
  "multichain_gas",
]);

export async function callUpstreamTool(toolName, args, apiKey = (process.env.BRASS_PERCH_API_KEY || UPSTREAM_API_KEY || "").trim()) {
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerch-Apify-Actor/1.0 (+https://brassperch.com/intel)",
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

  if (!res.ok) {
    throw new Error(`Upstream MCP HTTP ${res.status}`);
  }
  const rpc = await res.json();
  if (rpc?.error) {
    throw new Error(rpc.error.message || JSON.stringify(rpc.error));
  }
  const isErr = Boolean(rpc?.result?.isError);
  const textBlock = (rpc?.result?.content || []).find((c) => c.type === "text")?.text || "{}";
  let parsed;
  try {
    parsed = JSON.parse(textBlock);
  } catch {
    parsed = { rawText: textBlock };
  }
  if (isErr || parsed?.error || parsed?.paymentRequired) {
    throw new Error(parsed?.error || parsed?.reason || parsed?.message || textBlock.slice(0, 240));
  }
  return parsed;
}

export function buildTasksFromInput(input = {}) {
  const tool = VALID_TOOLS.has(input.tool) ? input.tool : "token_verdict";
  const tasks = [];

  if (tool === "token_verdict") {
    const list = Array.isArray(input.addresses) && input.addresses.length
      ? input.addresses
      : input.address
        ? [input.address]
        : ["EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"];
    for (const raw of list.slice(0, 100)) {
      const address = String(raw || "").trim();
      if (!address) continue;
      tasks.push({
        tool,
        target: address,
        args: { address, ...(input.chain ? { chain: String(input.chain).trim() } : {}) },
      });
    }
  } else if (tool === "wallet_portfolio") {
    const list = Array.isArray(input.addresses) && input.addresses.length
      ? input.addresses
      : input.address
        ? [input.address]
        : ["0x18233D560c5C5c49888a8f34c70B2a6953CdFE8e"];
    for (const raw of list.slice(0, 100)) {
      const address = String(raw || "").trim();
      if (!address) continue;
      tasks.push({
        tool,
        target: address,
        args: { address, ...(input.chains ? { chains: String(input.chains).trim() } : {}) },
      });
    }
  } else if (tool === "web_search") {
    const list = Array.isArray(input.queries) && input.queries.length
      ? input.queries
      : input.q
        ? [input.q]
        : ["Solana Base DeFi AI agent micropayments"];
    for (const raw of list.slice(0, 50)) {
      const q = String(raw || "").trim();
      if (!q) continue;
      tasks.push({
        tool,
        target: q,
        args: {
          q,
          category: input.category || "web",
          limit: Number(input.limit) || 8,
        },
      });
    }
  } else if (tool === "url_extract") {
    const list = Array.isArray(input.urls) && input.urls.length
      ? input.urls
      : input.url
        ? [input.url]
        : ["https://brassperch.com/intel"];
    for (const raw of list.slice(0, 50)) {
      const url = String(raw || "").trim();
      if (!url) continue;
      tasks.push({ tool, target: url, args: { url } });
    }
  } else if (tool === "defi_yields") {
    const symbol = String(input.symbol || "USDC").trim();
    const chain = String(input.chain || "Base").trim();
    tasks.push({
      tool,
      target: `${symbol}@${chain}`,
      args: {
        symbol,
        chain,
        minTvlUsd: Number.isFinite(Number(input.minTvlUsd)) ? Number(input.minTvlUsd) : 100000,
      },
    });
  } else if (tool === "multichain_gas") {
    tasks.push({ tool, target: "7-chain-gas-spot", args: {} });
  }

  return tasks;
}

function summarizeOutput(tool, data) {
  if (tool === "token_verdict") {
    const v = typeof data?.verdict === "object" && data.verdict ? data.verdict : data;
    return {
      verdict: typeof v?.verdict === "string" ? v.verdict : null,
      riskScore: v?.riskScore ?? null,
      summary: v?.verdictSummary || `${v?.verdict || "OK"} (risk ${v?.riskScore ?? "?"}/100)`,
    };
  }
  if (tool === "defi_yields") {
    return { verdict: "OK", riskScore: null, summary: `${data?.count ?? (data?.pools || []).length} live DeFi pools` };
  }
  if (tool === "web_search") {
    return { verdict: "OK", riskScore: null, summary: `${data?.count ?? (data?.results || []).length} search results` };
  }
  if (tool === "url_extract") {
    const ex = data?.extracted || data;
    return { verdict: "OK", riskScore: null, summary: ex?.title || "Extracted Markdown" };
  }
  if (tool === "wallet_portfolio") {
    return { verdict: "OK", riskScore: null, summary: `Total $${Number(data?.totalUsd ?? 0).toFixed(2)} across ${data?.chainsScanned ?? 6} chains` };
  }
  return { verdict: "OK", riskScore: null, summary: "7-chain gas & spot snapshot" };
}

const entryHref = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === entryHref) {
  await Actor.init();
  try {
    const input = (await Actor.getInput()) || {};
    const tasks = buildTasksFromInput(input);
    const isPayPerEvent = Boolean(Actor.getChargingManager?.()?.getPricingInfo?.()?.isPayPerEvent);
    log.info(`Running ${tasks.length} ${input.tool || "token_verdict"} task(s) via Brass Perch Intel edge (payPerEvent=${isPayPerEvent})...`);

    for (const task of tasks) {
      const data = await callUpstreamTool(task.tool, task.args);
      const meta = summarizeOutput(task.tool, data);

      await Actor.pushData({
        tool: task.tool,
        target: task.target,
        summary: meta.summary,
        verdict: meta.verdict,
        riskScore: meta.riskScore,
        completedAt: new Date().toISOString(),
        data,
      });

      // Charge Pay-Per-Event ONLY when monetized and after verified 200 OK dataset push
      if (isPayPerEvent) {
        await Actor.charge({ eventName: task.tool, count: 1 });
      }
    }
  } catch (err) {
    log.error(`Actor execution failed: ${err?.message || err}`);
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
