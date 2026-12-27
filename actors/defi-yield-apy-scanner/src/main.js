import crypto from "node:crypto";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { Actor, log } from "apify";

const UPSTREAM_MCP_URL = process.env.BRASS_PERCH_MCP_URL || "https://brassperch.com/mcp/b2b";
const UPSTREAM_ORIGIN = new URL(UPSTREAM_MCP_URL).origin;

export async function callBrassPerchB2b(toolName, args) {
  const apiKey = (process.env.BRASS_PERCH_API_KEY || "").trim();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerchLabs-Apify-B2B/3.5 (+https://brassperch.com/b2b)",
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

export async function callBoardSyncApi(subpath, payload, tenantKey) {
  const apiKey = (process.env.BRASS_PERCH_API_KEY || "").trim();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerchLabs-Apify-BoardSync/3.5",
    ...(tenantKey ? { "X-Brass-Perch-Tenant": tenantKey } : {}),
    ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
  };
  const res = await fetch(`${UPSTREAM_ORIGIN}${subpath}`, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok && data?.error !== "cursor_expired") {
    throw new Error(data?.error || `Upstream board_sync HTTP ${res.status}`);
  }
  return data;
}

function createSerialPpeCommitter({ strictEventMatch = false } = {}) {
  let queue = Promise.resolve();
  let budgetExhausted = false;

  const resolveEventName = (preferredEvent) => {
    const mgr = Actor.getChargingManager?.();
    const info = mgr?.getPricingInfo?.();
    if (!info?.isPayPerEvent) return null;
    const prices = info.perEventPrices || {};
    if ("apify-default-dataset-item" in prices) return null;
    if (strictEventMatch) {
      if (preferredEvent && typeof prices[preferredEvent] === "number" && prices[preferredEvent] > 0) {
        return preferredEvent;
      }
      throw new Error(
        `Paid board_sync event '${preferredEvent}' is not yet active on this Actor's PPE pricing schedule. Run with delivery='preview' ($0) or use mode='jobs'/'hiring_signals' until the event schedule activates.`
      );
    }
    const candidates = [preferredEvent, ...Object.keys(prices).filter((k) => !k.startsWith("apify-"))].filter(Boolean);
    return candidates.find((k) => typeof prices[k] === "number" && prices[k] > 0) || null;
  };

  const canAfford = (preferredEvent) => {
    const mgr = Actor.getChargingManager?.();
    const chosen = resolveEventName(preferredEvent);
    if (!chosen) return { chosen: null, affordable: true };
    if (budgetExhausted) return { chosen, affordable: false };
    if (typeof mgr?.calculateMaxEventChargeCountWithinLimit === "function") {
      const rem = mgr.calculateMaxEventChargeCountWithinLimit(chosen);
      if (typeof rem === "number" && rem <= 0) {
        budgetExhausted = true;
        return { chosen, affordable: false };
      }
    }
    return { chosen, affordable: true };
  };

  const commit = (row, preferredEvent, billable = true) => {
    const task = queue.then(async () => {
      const mgr = Actor.getChargingManager?.();
      const chosen = billable ? resolveEventName(preferredEvent) : null;
      const rowsArr = Array.isArray(row) ? row : [row];
      if (!chosen) {
        if (rowsArr.length > 0) await Actor.pushData(rowsArr);
        return { pushed: rowsArr.length, charged: 0, limitReached: false };
      }
      if (budgetExhausted) return { pushed: 0, charged: 0, limitReached: true };

      if (typeof mgr?.calculateMaxEventChargeCountWithinLimit === "function") {
        const remaining = mgr.calculateMaxEventChargeCountWithinLimit(chosen);
        if (typeof remaining === "number" && remaining <= 0) {
          budgetExhausted = true;
          return { pushed: 0, charged: 0, limitReached: true };
        }
        if (rowsArr.length > 0) await Actor.pushData(rowsArr);
        const receipt = await Actor.charge({ eventName: chosen, count: 1 });
        const remAfter = mgr.calculateMaxEventChargeCountWithinLimit(chosen);
        if (receipt?.eventChargeLimitReached || (typeof remAfter === "number" && remAfter <= 0)) {
          budgetExhausted = true;
        }
        return { pushed: rowsArr.length, charged: 1, limitReached: budgetExhausted };
      }

      const receipt = await Actor.charge({ eventName: chosen, count: 1 });
      const chargedCount =
        typeof receipt?.chargedCount === "number" ? receipt.chargedCount : receipt?.eventChargeLimitReached ? 0 : 1;
      if (chargedCount <= 0) {
        budgetExhausted = true;
        return { pushed: 0, charged: 0, limitReached: true };
      }
      if (rowsArr.length > 0) await Actor.pushData(rowsArr);
      if (receipt?.eventChargeLimitReached) budgetExhausted = true;
      return { pushed: rowsArr.length, charged: chargedCount, limitReached: budgetExhausted };
    });
    queue = task.catch(() => {});
    return task;
  };

  const commitBoardPackage = (pkg, writeManifestFn) => {
    const task = queue.then(async () => {
      const mgr = Actor.getChargingManager?.();
      const billable = Boolean(pkg.chargeEventName);
      const { chosen, affordable } = billable ? canAfford(pkg.chargeEventName) : { chosen: null, affordable: true };
      if (!affordable) {
        return { committed: false, pushed: 0, charged: 0, limitReached: true };
      }
      if (Array.isArray(pkg.events) && pkg.events.length > 0) {
        await Actor.pushData(pkg.events.map((e) => ({ recordType: "board_sync_event", ...e })));
      }
      if (writeManifestFn) {
        await writeManifestFn(pkg.boardKey, chosen);
      }
      if (chosen) {
        const receipt = await Actor.charge({ eventName: chosen, count: 1 });
        const remAfter = typeof mgr?.calculateMaxEventChargeCountWithinLimit === "function"
          ? mgr.calculateMaxEventChargeCountWithinLimit(chosen)
          : null;
        if (receipt?.eventChargeLimitReached || (typeof remAfter === "number" && remAfter <= 0)) {
          budgetExhausted = true;
        }
        return { committed: true, pushed: pkg.events?.length || 0, charged: 1, eventName: chosen, limitReached: budgetExhausted };
      }
      return { committed: true, pushed: pkg.events?.length || 0, charged: 0, eventName: null, limitReached: false };
    });
    queue = task.catch(() => {});
    return task;
  };

  return { commit, commitBoardPackage, canAfford, isBudgetExhausted: () => budgetExhausted };
}

function derivePseudonymousTenantKey() {
  const rawUser = String(process.env.APIFY_USER_ID || "anonymous_local").trim();
  return crypto.createHash("sha256").update(`bp_board_sync_v1:${rawUser}`).digest("hex").slice(0, 32);
}

const entryHref = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === entryHref) {
  await Actor.init();
  try {
    const input = (await Actor.getInput()) || {};
    const mode = input.mode === "board_sync" ? "board_sync" : input.mode === "hiring_signals" ? "hiring_signals" : "jobs";

    if (mode === "board_sync") {
      const delivery = String(input.delivery || "auto").trim().toLowerCase();
      const watchId = String(input.watchId || "default").trim();
      const boards = Array.isArray(input.boards) ? input.boards : [];
      const maxBoards = Math.min(50, Math.max(1, Number(input.maxBoards || 25)));
      const tenantKey = derivePseudonymousTenantKey();

      if (delivery === "preview") {
        log.info(`Running zero-charge board_sync coverage preview (watchId=${watchId}, boards=${boards.length})...`);
        const preview = await callBoardSyncApi("/api/b2b/board-sync/preview", { watchId, boards, maxBoards, delivery: "preview" }, tenantKey);
        if (typeof Actor.setValue === "function") {
          await Actor.setValue("MANIFEST", preview);
        }
        const previewRows = (preview.boards || []).map((b) => ({
          recordType: "board_sync_preview",
          ...b,
          generatedAt: preview.generatedAt,
        }));
        if (previewRows.length > 0) await Actor.pushData(previewRows);
        log.info(`Previewed ${previewRows.length} board(s) at $0 charge.`);
      } else {
        const committer = createSerialPpeCommitter({ strictEventMatch: true });
        if (delivery === "auto") {
          // Fail fast before upstream state lease if paid PPE events are not active on this Actor's schedule
          const info = Actor.getChargingManager?.()?.getPricingInfo?.();
          if (info?.isPayPerEvent && !("apify-default-dataset-item" in (info.perEventPrices || {}))) {
            committer.canAfford("board_baseline");
            committer.canAfford("board_day");
          }
        }

        const syncRes = await callBoardSyncApi(
          "/api/b2b/board-sync",
          {
            watchId,
            boards,
            maxBoards,
            delivery,
            cursor: input.cursor || "",
            schemaVersion: 1,
            autoCommit: false,
          },
          tenantKey
        );

        if (syncRes?.error === "cursor_expired") {
          if (typeof Actor.setValue === "function") {
            await Actor.setValue("MANIFEST", syncRes);
          }
          throw new Error(`${syncRes.error}: ${syncRes.message} (earliestAvailableAt=${syncRes.earliestAvailableAt || "none"})`);
        }

        if (delivery === "replay") {
          const evs = Array.isArray(syncRes.events) ? syncRes.events : [];
          if (evs.length > 0) {
            await Actor.pushData(evs.map((e) => ({ recordType: "board_sync_event", ...e })));
          }
          if (typeof Actor.setValue === "function") {
            await Actor.setValue("MANIFEST", syncRes.manifest);
          }
          log.info(`Replayed ${evs.length} historical event(s) from cursor at $0 charge.`);
        } else {
          const packages = Array.isArray(syncRes.boardPackages) ? syncRes.boardPackages : [];
          const committedBoards = [];
          const actualBilledUnits = [];
          let totalEventsPushed = 0;
          let stoppedByCap = false;

          for (const pkg of packages) {
            const resPkg = await committer.commitBoardPackage(pkg, async (boardKey, eventName) => {
              if (typeof Actor.setValue === "function") {
                await Actor.setValue("MANIFEST", {
                  ...syncRes.manifest,
                  committedBoards: [...committedBoards, boardKey],
                  billedUnits: eventName
                    ? [...actualBilledUnits, { boardKey, eventName, count: 1 }]
                    : actualBilledUnits,
                  hasMore: committedBoards.length + 1 < packages.length,
                });
              }
            });
            if (!resPkg.committed) {
              stoppedByCap = true;
              break;
            }
            committedBoards.push(pkg.boardKey);
            totalEventsPushed += resPkg.pushed;
            if (resPkg.charged > 0 && resPkg.eventName) {
              actualBilledUnits.push({ boardKey: pkg.boardKey, eventName: resPkg.eventName, count: 1 });
            }
            if (resPkg.limitReached && committedBoards.length < packages.length) {
              stoppedByCap = true;
              break;
            }
          }

          const ack = await callBoardSyncApi(
            "/api/b2b/board-sync/ack",
            { deliveryKey: syncRes.deliveryKey, committedBoards },
            tenantKey
          );

          const finalManifest = {
            ...syncRes.manifest,
            nextCursor: ack.nextCursor || syncRes.manifest.nextCursor,
            boards: (syncRes.manifest.boards || []).filter((b) => committedBoards.includes(b.boardKey)),
            billedUnits: actualBilledUnits,
            hasMore: stoppedByCap || committedBoards.length < packages.length,
          };
          if (typeof Actor.setValue === "function") {
            await Actor.setValue("MANIFEST", finalManifest);
          }
          log.info(
            `board_sync complete: ${committedBoards.length}/${packages.length} board(s) synced, ${totalEventsPushed} event(s) delivered, ${actualBilledUnits.length} board check(s) billed.`
          );
        }
      }
    } else {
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

      log.info(`Querying Brass Perch ATS Graph (mode=${mode}, limit=${limit})...`);
      const res = await callBrassPerchB2b("ats_jobs_search", args);

      const committer = createSerialPpeCommitter();
      let pushed = 0;
      const generatedAt = new Date().toISOString();
      if (mode === "hiring_signals") {
        const companies = Array.isArray(res?.hiringCompanies) ? res.hiringCompanies : [];
        for (const c of companies) {
          if (committer.isBudgetExhausted()) break;
          const earliestSampleSeen = (c.sampleRoles || []).map((r) => r?.firstSeenAt).filter(Boolean).sort()[0] || null;
          const matchedCount = Number(c.matchedOpenRolesCount || 0);
          const remoteCount = Number(c.remoteRolesCount || 0);
          const out = await committer.commit(
            {
              recordType: "hiring_signal",
              companyName: c.companyName,
              domain: c.domain || null,
              atsProvider: c.atsProvider,
              boardKey: c.boardKey,
              matchedOpenRolesCount: matchedCount,
              remoteRolesCount: remoteCount,
              title: `${matchedCount} open roles (${remoteCount} remote)`,
              department: null,
              location: remoteCount > 0 ? "Remote eligible" : "Onsite / Hybrid",
              workplace: remoteCount > 0 ? "remote" : "onsite",
              isRemote: remoteCount > 0,
              salaryMinUsd: null,
              salaryMaxUsd: c.highestSalaryMaxUsd ?? null,
              techKeywords: c.detectedTechStackInJobs || [],
              verifiedEmails: c.verifiedEmails || [],
              dnsTxtVerifiedSaas: c.dnsTxtVerifiedSaas || [],
              mxProvider: c.mxProvider || null,
              sampleRoles: c.sampleRoles || [],
              url: c.sampleRoles?.[0]?.url || (c.domain ? `https://${c.domain}` : ""),
              firstSeenAt: c.firstSeenAt || earliestSampleSeen,
              latestFirstSeenAt: c.latestFirstSeenAt || c.firstSeenAt || earliestSampleSeen,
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
              boardKey: j.jobId ? j.jobId.split(":").slice(0, 2).join(":") : null,
              title: j.title,
              department: j.department || null,
              location: j.location || "Unspecified",
              workplace: j.workplace || (j.isRemote ? "remote" : "unknown"),
              isRemote: Boolean(j.isRemote),
              employmentType: j.employmentType || "FullTime",
              salary: j.salary || null,
              salaryMinUsd: j.salaryMinUsd ?? null,
              salaryMaxUsd: j.salaryMaxUsd ?? null,
              sourcePostedAt: j.sourcePostedAt || null,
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

      log.info(`Pushed ${pushed} verified ATS record(s) to dataset.`);
    }
  } catch (err) {
    log.error(`ATS Jobs Actor failed: ${err?.message || err}`);
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
