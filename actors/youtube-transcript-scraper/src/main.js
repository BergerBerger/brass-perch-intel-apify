import path from "node:path";
import { pathToFileURL } from "node:url";
import { Actor, log } from "apify";

const UPSTREAM_MCP_URL = process.env.BRASS_PERCH_MCP_URL || "https://brassperch.com/mcp/world";
const YT_VR_UA = "com.google.android.apps.youtube.vr.oculus/1.60.19 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip";
const MAX_SEGMENTS = 10000;

export function parseYoutubeVideoId(raw) {
  const s = String(raw || "").trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(s)) return s;
  try {
    const u = new URL(s.startsWith("http") ? s : `https://${s}`);
    const host = u.hostname.toLowerCase();
    if (host === "youtu.be") {
      const seg = u.pathname.split("/").filter(Boolean)[0] || "";
      if (/^[A-Za-z0-9_-]{11}$/.test(seg)) return seg;
    }
    if (host.endsWith("youtube.com") || host.endsWith("youtube-nocookie.com")) {
      const v = u.searchParams.get("v") || "";
      if (/^[A-Za-z0-9_-]{11}$/.test(v)) return v;
      const parts = u.pathname.split("/").filter(Boolean);
      if ((parts[0] === "shorts" || parts[0] === "embed" || parts[0] === "live" || parts[0] === "v") && /^[A-Za-z0-9_-]{11}$/.test(parts[1] || "")) {
        return parts[1];
      }
    }
  } catch {}
  return null;
}

export async function fetchDirectYoutubeTranscript(videoId, preferredLang = "en") {
  const players = [
    {
      ua: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_1 like Mac OS X;)",
      client: { clientName: "IOS", clientVersion: "20.10.4", deviceMake: "Apple", deviceModel: "iPhone16,2", osName: "iPhone", osVersion: "18.3.1.22D72", hl: "en", gl: "US" },
    },
    {
      ua: "com.google.android.youtube/20.10.38 (Linux; U; Android 14) gzip",
      client: { clientName: "ANDROID", clientVersion: "20.10.38", androidSdkVersion: 34, osName: "Android", osVersion: "14", hl: "en", gl: "US" },
    },
    {
      ua: YT_VR_UA,
      client: { clientName: "ANDROID_VR", clientVersion: "1.60.19", deviceMake: "Oculus", deviceModel: "Quest 3", androidSdkVersion: 32, osName: "Android", osVersion: "12L", hl: "en", gl: "US" },
    },
  ];
  const lang = String(preferredLang || "en").toLowerCase();
  let vd = {};
  let tracks = [];
  let chosen = null;
  let validPlayerSeen = false;
  let lastHttpStatus = 0;
  const allSegments = [];

  for (const p of players) {
    const pRes = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
      method: "POST",
      headers: { "Content-Type": "application/json", "User-Agent": p.ua },
      body: JSON.stringify({ videoId, context: { client: p.client } }),
    }).catch(() => null);
    if (!pRes) continue;
    lastHttpStatus = pRes.status || lastHttpStatus;
    if (!pRes.ok) continue;
    const pJson = await pRes.json().catch(() => null);
    if (!pJson || typeof pJson !== "object") continue;
    if (pJson?.videoDetails?.title || pJson?.playabilityStatus?.status === "OK") {
      validPlayerSeen = true;
    }
    if (!vd.title && pJson?.videoDetails?.title) vd = pJson.videoDetails;
    const tr = pJson?.captions?.playerCaptionsTracklistRenderer?.captionTracks || [];
    if (!tr.length) continue;
    if (!tracks.length) tracks = tr;
    const cand =
      tr.find((t) => String(t.languageCode || "").toLowerCase() === lang && t.kind !== "asr") ||
      tr.find((t) => String(t.languageCode || "").toLowerCase() === lang) ||
      tr.find((t) => String(t.languageCode || "").toLowerCase().startsWith(lang)) ||
      tr[0] ||
      null;
    if (cand?.baseUrl) {
      const sr = await fetch(`${cand.baseUrl}&fmt=json3`, { headers: { "User-Agent": p.ua } }).catch(() => null);
      const raw = sr && sr.ok ? await sr.text().catch(() => "") : "";
      if (raw.trim().startsWith("{")) {
        const sj = JSON.parse(raw);
        const parsed = [];
        for (const ev of sj?.events || []) {
          if (!Array.isArray(ev?.segs)) continue;
          const text = ev.segs.map((s) => s.utf8 || "").join("").replace(/\s+/g, " ").trim();
          if (!text) continue;
          parsed.push({
            startSec: Number(((ev.tStartMs || 0) / 1000).toFixed(2)),
            durationSec: Number(((ev.dDurationMs || 0) / 1000).toFixed(2)),
            text,
          });
        }
        if (parsed.length > 0) {
          allSegments.push(...parsed);
          chosen = cand;
          tracks = tr;
          break;
        }
      }
    }
  }

  if (!validPlayerSeen && allSegments.length === 0) {
    throw new Error(`YouTube player upstreams failed (last HTTP ${lastHttpStatus || "unreachable"}).`);
  }

  const transcriptText = allSegments.map((s) => s.text).join(" ").trim();
  const returnedSegments = allSegments.slice(0, MAX_SEGMENTS);
  const wordCount = transcriptText ? transcriptText.split(/\s+/).filter(Boolean).length : 0;

  return {
    videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title: vd.title || null,
    channelName: vd.author || null,
    channelId: vd.channelId || null,
    lengthSeconds: vd.lengthSeconds ? Number(vd.lengthSeconds) : null,
    viewCount: vd.viewCount ? Number(vd.viewCount) : null,
    captionsAvailable: wordCount > 0 && returnedSegments.length > 0,
    selectedLanguage: wordCount > 0 ? chosen?.languageCode || null : null,
    isAutoGenerated: wordCount > 0 && chosen ? chosen.kind === "asr" : null,
    availableLanguages: tracks.map((t) => ({ languageCode: t.languageCode || "", isAutoGenerated: t.kind === "asr" })),
    keywords: Array.isArray(vd.keywords) ? vd.keywords.slice(0, 25) : [],
    shortDescription: vd.shortDescription ? String(vd.shortDescription).slice(0, 600) : null,
    segmentCount: allSegments.length,
    segmentsReturned: returnedSegments.length,
    segmentsTruncated: allSegments.length > returnedSegments.length,
    wordCount,
    estimatedTokens: Math.ceil(transcriptText.length / 4),
    transcriptText,
    segments: returnedSegments,
  };
}

export async function callUpstreamYoutube(args) {
  const apiKey = (process.env.BRASS_PERCH_API_KEY || "").trim();
  const headers = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "BrassPerchLabs-Apify-YouTubeTranscript/3.4 (+https://brassperch.com/omni)",
  };
  const cleanArgs = { ...args, maxSegments: MAX_SEGMENTS };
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
      params: { name: "youtube_transcript_intel", arguments: cleanArgs },
    }),
  });
  if (!res.ok) throw new Error(`Upstream HTTP ${res.status}`);
  const rpc = await res.json();
  const textBlock = (rpc?.result?.content || []).find((c) => c.type === "text")?.text || "{}";
  const parsed = JSON.parse(textBlock);
  if (parsed?._billing?.mode === "free_trial" || parsed?.preview === true) {
    const err = new Error("Partner authentication required: upstream returned a free preview payload.");
    err.isFatalAuthError = true;
    throw err;
  }
  if (rpc?.error || rpc?.result?.isError || parsed?.error || parsed?.paymentRequired) {
    const err = new Error(parsed?.error || parsed?.message || rpc?.error?.message || textBlock.slice(0, 200));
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
        } catch (storageErr) {
          storageErr.isFatalInfraError = true;
          throw storageErr;
        }
        return { pushed: 1, charged: 0, limitReached: false };
      }

      if (budgetExhausted) {
        return { pushed: 0, charged: 0, limitReached: true };
      }

      if (typeof mgr?.calculateMaxEventChargeCountWithinLimit === "function") {
        const remaining = mgr.calculateMaxEventChargeCountWithinLimit(chosen);
        if (typeof remaining === "number" && remaining <= 0) {
          budgetExhausted = true;
          return { pushed: 0, charged: 0, limitReached: true };
        }
        try {
          await Actor.pushData(row);
        } catch (storageErr) {
          storageErr.isFatalInfraError = true;
          throw storageErr;
        }
        let receipt;
        try {
          receipt = await Actor.charge({ eventName: chosen, count: 1 });
        } catch (chargeErr) {
          chargeErr.isFatalInfraError = true;
          throw chargeErr;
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
      } catch (chargeErr) {
        chargeErr.isFatalInfraError = true;
        throw chargeErr;
      }
      const chargedCount =
        typeof receipt?.chargedCount === "number" ? receipt.chargedCount : receipt?.eventChargeLimitReached ? 0 : 1;
      if (chargedCount <= 0) {
        budgetExhausted = true;
        return { pushed: 0, charged: 0, limitReached: true };
      }
      try {
        await Actor.pushData(row);
      } catch (storageErr) {
        storageErr.isFatalInfraError = true;
        throw storageErr;
      }
      if (receipt?.eventChargeLimitReached) budgetExhausted = true;
      return { pushed: 1, charged: chargedCount, limitReached: budgetExhausted };
    });
    queue = task.catch(() => {});
    return task;
  };

  return {
    commit,
    isBudgetExhausted: () => budgetExhausted,
  };
}

const entryHref = process.argv[1] ? pathToFileURL(path.resolve(process.argv[1])).href : "";
if (import.meta.url === entryHref) {
  await Actor.init();
  try {
    const input = (await Actor.getInput()) || {};
    const rawVideos = [
      ...(Array.isArray(input.videos) ? input.videos : []),
      ...(Array.isArray(input.urls) ? input.urls : []),
      ...(input.videoId ? [input.videoId] : []),
      ...(input.url ? [input.url] : []),
    ]
      .map((s) => String(s || "").trim())
      .filter(Boolean);
    const targets = [...new Set((rawVideos.length ? rawVideos : ["dQw4w9WgXcQ"]).map(parseYoutubeVideoId).filter(Boolean))].slice(0, 1000);
    const lang = String(input.lang || "en").trim();

    log.info(`Extracting zero-proxy YouTube transcripts & metadata for ${targets.length} video(s) with 8x concurrency (lang=${lang})...`);
    const committer = createSerialPpeCommitter();
    let pushed = 0;
    let billable = 0;
    let succeeded = 0;
    let failedCount = 0;
    let firstError = null;
    let fatalError = null;
    let idx = 0;
    const workers = Array.from({ length: Math.min(8, targets.length) }, async () => {
      while (idx < targets.length && !committer.isBudgetExhausted() && !fatalError) {
        const vid = targets[idx++];
        try {
          let item = null;
          try {
            item = await callUpstreamYoutube({ videoId: vid, lang });
          } catch (upErr) {
            if (upErr?.isFatalAuthError) throw upErr;
            item = null;
          }
          if (!item || !String(item.transcriptText || "").trim()) {
            const direct = await fetchDirectYoutubeTranscript(vid, lang).catch((dErr) => {
              if (!item) throw dErr;
              return null;
            });
            if (direct && (String(direct.transcriptText || "").trim() || !item)) {
              item = { ...item, ...direct };
            }
          }
          if (!item) throw new Error("Unable to fetch YouTube player response");
          succeeded++;
          if (committer.isBudgetExhausted() || fatalError) break;

          const rawSegs = Array.isArray(item.segments)
            ? item.segments.filter((s) => s && typeof s.text === "string" && s.text.trim().length > 0)
            : [];
          const returnedSegments = rawSegs.slice(0, MAX_SEGMENTS);
          const totalSegmentCount = Math.max(Number(item.segmentCount || 0), rawSegs.length);
          const cleanText = String(item.transcriptText || "").trim() || returnedSegments.map((s) => s.text.trim()).join(" ").trim();
          const actualWords = cleanText ? cleanText.split(/\s+/).filter(Boolean).length : 0;
          const isBillable = actualWords > 0 && returnedSegments.length > 0;
          const isTruncated = Boolean(item.segmentsTruncated) || totalSegmentCount > returnedSegments.length;

          const out = await committer.commit(
            {
              videoId: item.videoId || vid,
              url: item.url || `https://www.youtube.com/watch?v=${vid}`,
              title: item.title || null,
              channelName: item.channelName || null,
              channelId: item.channelId || null,
              lengthSeconds: item.lengthSeconds ?? null,
              viewCount: item.viewCount ?? null,
              captionsAvailable: isBillable,
              selectedLanguage: isBillable ? item.selectedLanguage || null : null,
              isAutoGenerated: isBillable ? item.isAutoGenerated ?? null : null,
              segmentCount: isBillable ? totalSegmentCount : 0,
              segmentsReturned: isBillable ? returnedSegments.length : 0,
              segmentsTruncated: isBillable ? isTruncated : false,
              wordCount: isBillable ? actualWords : 0,
              estimatedTokens: isBillable ? Math.ceil(cleanText.length / 4) : 0,
              transcriptText: isBillable ? cleanText : "",
              segments: isBillable ? returnedSegments : [],
              availableLanguages: item.availableLanguages || [],
              keywords: item.keywords || [],
              shortDescription: item.shortDescription || null,
            },
            "transcript_extracted",
            isBillable
          );
          pushed += out.pushed;
          if (isBillable && out.charged > 0) billable += out.charged;
        } catch (e) {
          if (e?.isFatalInfraError || e?.isFatalAuthError) {
            if (!fatalError) fatalError = e;
            break;
          }
          failedCount++;
          if (!firstError) firstError = e?.message || String(e);
          log.warning(`Skipped video '${vid}': ${e?.message || e}`);
        }
      }
    });
    await Promise.all(workers);

    if (fatalError) throw fatalError;
    if (succeeded === 0 && failedCount > 0) {
      throw new Error(`All ${failedCount} YouTube transcript request(s) failed: ${firstError}`);
    }

    log.info(`Pushed ${pushed} YouTube transcript record(s) (${billable} non-empty transcripts billed).`);
  } catch (err) {
    log.error(`YouTube Transcript Actor failed: ${err?.message || err}`);
    await Actor.fail(err?.message || String(err));
  } finally {
    await Actor.exit();
  }
}
