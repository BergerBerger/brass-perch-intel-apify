#!/usr/bin/env node
// Offline YouTube Actor checks. Use Node 22.15+ with this checkout's installed Apify SDK.
// Run with node youtube-probe.mjs <actor-repository-root>
// Each fixture gets a fresh process, an empty environment and mocked HTTP and SDK I/O.
// The SDK's ChargingManager computes limits locally. No platform, video or billing service
// is contacted. A simulated charge request here does not establish a real payment.
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { Socket } from 'node:net'
import { resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = process.argv[2] && resolve(process.argv[2])
if (!root) throw new Error('Run with node youtube-probe.mjs <actor-repository-root>')
const fixture = process.argv[3]
const cases = {
  'valid transcript':      r => !r.failed && r.rows === 1 && r.requests === 1 && r.words === 1,
  'verified captionless':   r => !r.failed && r.rows === 1 && r.requests === 0 && r.hasTitle && !r.words,
  'all services 503':      r => r.failed && !r.rows && !r.requests,
  'free preview only':     r => !r.requests && !r.rows,
  'empty text with count': r => !r.requests,
  'dataset write failure': r => r.failed && !r.rows && !r.requests,
  'charge failure':        r => r.failed,
  '10001 direct segments': r => !r.failed && r.rows === 1 && r.segments === 10000 && r.truncated,
  'below one event':       r => r.capacity === 0 && r.requests === 0 && !r.rows,
  'one event concurrent':  r => r.capacity === 1 && r.requests === 1 && r.rows === 1 && !r.failed,
}

if (!fixture) {
  const results = []
  for (const [label, meetsContract] of Object.entries(cases)) {
    const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), root, label], {
      env: {}, encoding: 'utf8', timeout: 15000,
    })
    if (child.status !== 0) {
      console.error('Harness error in ' + label + '. Check the repository and installed SDK.')
      console.error(child.error?.message || child.stderr)
      process.exit(2)
    }
    const r = JSON.parse(child.stdout.trim().split('\n').at(-1))
    if (!results.length) console.log('Offline simulation with Node ' + process.version + ' and Apify SDK ' + r.version)
    results.push({
      fixture: label, check: meetsContract(r) ? 'PASS' : 'FAIL',
      actor: r.failed ? 'failed' : 'success', HTTP: r.http, capacity: r.capacity,
      requests: r.requests, rows: r.rows, warnings: r.warnings,
      segments: r.segments, truncated: r.truncated,
    })
  }
  console.table(results)
  console.log('HTTP counts synthetic fetch calls. Requests count simulated billing attempts, including a rejected attempt.')
  console.log('Capacity comes from the installed SDK. Platform enforcement, actual charges, network reliability and memory use are outside this test.')
  const failures = results.filter(r => r.check === 'FAIL').length
  console.log(failures + ' of ' + results.length + ' checks failed. Exit 1 means a behavior check failed. Exit 2 means a harness error.')
  process.exitCode = failures ? 1 : 0
} else {
  if (!Object.hasOwn(cases, fixture)) throw new Error('Unknown fixture')
  const deny = () => { throw new Error('Network access disabled in offline fixture') }
  Socket.prototype.connect = deny
  globalThis.fetch = deny
  const base = resolve(root, 'actors/youtube-transcript-scraper')
  const sdk = resolve(root, 'node_modules/apify')
  const readJSON = p => JSON.parse(readFileSync(p, 'utf8'))
  const version = readJSON(resolve(sdk, 'package.json')).version
  const { ChargingManager } = await import(pathToFileURL(resolve(sdk, 'dist/charging.js')).href)
  const event = 'transcript_extracted'
  const events = readJSON(resolve(base, '.actor/pay_per_event.json'))
  const unit = events[event].eventPriceUsd
  const budget = fixture === 'below one event' ? unit / 2 : fixture === 'one event concurrent' ? unit : unit * 10
  const config = {
    isAtHome: true, actorRunId: 'offline', maxTotalChargeUsd: budget,
    actorPricingInfo: JSON.stringify({ pricingModel: 'PAY_PER_EVENT', pricingPerEvent: { actorChargeEvents: events } }),
    chargedEventCounts: '{}',
  }
  const result = {
    version, failed: false, warnings: 0, requests: 0, rows: 0, http: 0, words: 0,
    segments: 0, hasTitle: false, truncated: false,
  }
  const fakePlatform = {
    run: () => ({
      async charge({ eventName, count }) {
        if (eventName !== event) throw new Error('Unexpected event')
        result.requests += count
        if (fixture === 'charge failure') throw new Error('Synthetic billing failure')
      },
    }),
  }
  const manager = new ChargingManager({ get: key => config[key] }, fakePlatform)
  await manager.init()
  result.capacity = manager.calculateMaxEventChargeCountWithinLimit(event)
  const videos = Array.from({ length: fixture === 'one event concurrent' ? 3 : 1 },
    (_, i) => 'fixture-' + String(i).padStart(3, '0'))
  function write(row) {
    if (fixture === 'dataset write failure') throw new Error('Synthetic storage failure')
    result.rows++
    result.words += row.wordCount || 0
    result.hasTitle ||= Boolean(row.title)
    result.segments += row.segments?.length || 0
    result.truncated ||= Boolean(row.segmentsTruncated)
  }
  globalThis.offlineActor = {
    Actor: {
      async init() {},
      async getInput() { return { videos, lang: 'en' } },
      getChargingManager: () => manager,
      charge: options => manager.charge(options),
      async pushData(item, eventName) {
        // The current Actor uses separate charge() and pushData(). Model write-before-
        // charge for event-aware pushData, if used, without opening a dataset.
        const rows = Array.isArray(item) ? item : [item]
        if (!eventName) { rows.forEach(write); return }
        const { limitedItems } = manager.calculatePushDataLimits({ items: rows, eventName, isDefaultDataset: true })
        limitedItems.forEach(write)
        return manager.charge({ eventName, count: limitedItems.length })
      },
      async fail() { result.failed = true },
      async exit() { result.exited = true },
    },
    log: { info() {}, warning() { result.warnings++ }, error() {} },
  }
  const virtualSDK = 'data:text/javascript,' + encodeURIComponent('export const { Actor, log } = globalThis.offlineActor')
  registerHooks({
    resolve(specifier, context, next) {
      return specifier === 'apify' ? { url: virtualSDK, shortCircuit: true } : next(specifier, context)
    },
  })
  const failHTTP = () => new Response(null, { status: 503 })
  globalThis.fetch = async (_url, options) => {
    result.http++
    const body = options?.body ? JSON.parse(options.body) : {}
    if (fixture === 'all services 503') return failHTTP()
    if (fixture === '10001 direct segments') {
      if (body.params) return failHTTP()
      if (body.videoId) return Response.json({
        videoDetails: { title: 'Fixture' },
        captions: { playerCaptionsTracklistRenderer: {
          captionTracks: [{ languageCode: 'en', baseUrl: 'https://fixture.invalid/?track=1' }],
        } },
      })
      return Response.json({ events: Array.from({ length: 10001 }, (_, i) => ({
        tStartMs: i * 1000, dDurationMs: 1000, segs: [{ utf8: 'fixture' }],
      })) })
    }
    if (!body.params) {
      if (fixture === 'verified captionless') return Response.json({
        playabilityStatus: { status: 'OK' }, videoDetails: { title: 'Fixture' },
      })
      return failHTTP()
    }
    const empty = ['empty text with count', 'verified captionless'].includes(fixture)
    const data = {
      videoId: body.params.arguments.videoId, title: 'Fixture', selectedLanguage: empty ? null : 'en',
      transcriptText: empty ? '' : 'fixture', wordCount: fixture === 'verified captionless' ? 0 : 1,
      segments: empty ? [] : [{ startSec: 0, durationSec: 1, text: 'fixture' }],
    }
    if (fixture === 'free preview only') Object.assign(data, { preview: true, _billing: { mode: 'free_trial' } })
    return Response.json({ result: { content: [{ type: 'text', text: JSON.stringify(data) }] } })
  }
  process.argv[1] = resolve(base, 'src/main.js')
  await import(pathToFileURL(process.argv[1]).href)
  if (!result.exited || !result.http) throw new Error('Actor fixture did not run')
  console.log(JSON.stringify(result))
}
