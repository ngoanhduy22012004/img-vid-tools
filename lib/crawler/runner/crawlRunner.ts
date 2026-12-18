// Server only. The crawl loop for one job run. Queue-independent: called by any JobQueue worker.
// Flow per URL: claim → host (robots per origin) → breaker → rate limit → fetch → classify → process → store → discover.
// Whole-domain crawls visit several hosts: each gets its own robots.txt, crawl-delay, rate limit and
// circuit breaker. A failing or restricted non-start host is excluded for the run; the start host
// keeps job-level behaviour (pause / needs_operator).
import { connectDB } from '@/lib/mongo'
import { CrawlFrontier } from '@/models/CrawlFrontier'
import { CrawlJob, type ICrawlJob } from '@/models/CrawlJob'
import { CrawlPage } from '@/models/CrawlPage'
import type { HostStateDto, JobStatus, RobotsInfo } from '@/types/crawl'
import { DISCOVERY, DOMAIN, FRONTIER, QUALITY, WORKER, frontierCap, jobRetryBudget } from '../config'
import { retryDelay } from '../control/backoff'
import { checkBreaker, recordFailure, recordSuccess } from '../control/circuitBreaker'
import { acquireLease, fenced, LeaseLostError, releaseLease, startHeartbeat, type Lease } from '../control/lease'
import { acquireSlot, penalize, releaseSlot, type Slot } from '../control/rateLimiter'
import { audit, transition } from '../control/stateMachine'
import { fetchRobots, robotsBlocksCrawl, type RobotsPolicy } from '../discovery/robots'
import { readSitemaps } from '../discovery/sitemap'
import { FOLLOWABLE_LINK_KINDS } from '../extract/html'
import { newIsolatedContext, type IsolatedContext } from '../fetch/browser'
import { fetchPage, type FetchOutcome } from '../fetch/fetchPage'
import { normalizeUrl, TrapTracker } from '../frontier/normalize'
import { jobLogger, type JobLogger } from '../monitor/logger'
import { processPage } from '../process/processPage'
import { isRecordDropAnomaly } from '../process/quality'
import { inScope, parseHttpUrl, scopeFromJob, type Scope } from '../security/urlGuard'
import * as repo from '../storage/repo'
import { computeQuality, percentile } from '../storage/stats'
import type { CrawlTask } from '../queue/JobQueue'

const MAX_RAW_BYTES = 8 * 1024 * 1024

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>(resolve => {
    const t = setTimeout(resolve, ms)
    signal.addEventListener('abort', () => {
      clearTimeout(t)
      resolve()
    }, { once: true })
  })

interface HostState {
  origin: string
  /** URL.host (lowercase, with port if any): key for the rate limiter and circuit breaker. */
  host: string
  robots: RobotsPolicy | null
  checkedAt: number
  pagesSinceCheck: number
  delayMs: number
  excluded?: string
  summary: HostStateDto
}

interface RunState {
  job: ICrawlJob
  lease: Lease
  log: JobLogger
  actor: string
  scope: Scope
  startHost: string
  /** Both http and https allowed → frontier dedupe ignores the scheme. */
  ignoreScheme: boolean
  hosts: Map<string, HostState>
  excludedHosts: Map<string, string>
  /** Host summaries saved by an earlier attempt of this run (resume). */
  restored: Map<string, HostStateDto>
  hostCapLogged: boolean
  /** robots-disallowed links recorded as skipped frontier entries (bounded). */
  skippedRecorded: number
  tracker: TrapTracker
  frontierCount: number
  frontierLimit: number
  attempted: number
  okPages: number
  retriesUsed: number
  retryBudget: number
  responseTimes: number[]
  statusDist: Record<string, number>
  consecutiveFailures: number
  recordHistory: number[]
  anomalyPages: number
  anomalies: string[]
  prevPages: Awaited<ReturnType<typeof repo.previousRunPages>>
  runStartedAt: number
}

type EndStatus = Extract<JobStatus, 'completed' | 'paused' | 'stopped' | 'failed' | 'needs_operator'>

export async function runCrawl(task: CrawlTask, workerId: string): Promise<void> {
  await connectDB()
  const initial = await CrawlJob.findById(task.jobId)
  if (!initial || initial.runNo !== task.runNo) return

  const lease = await acquireLease(task.jobId, workerId, task.runNo)
  if (!lease) {
    console.log(`[crawl:${task.jobId}] another worker holds the lease or the job is not runnable — skipping`)
    return
  }
  const log = jobLogger(task.jobId, task.runNo)
  const actor = `worker:${workerId}`
  const abort = new AbortController()
  const stopHeartbeat = startHeartbeat(lease, () => {
    log.warn('lease_lost', 'Lease could not be renewed; stopping this worker')
    abort.abort()
  })
  let ctx: IsolatedContext | null = null

  try {
    let job: ICrawlJob | null = initial
    const now = new Date()
    if (job.status === 'queued') {
      job = await transition(task.jobId, ['queued'], 'running', {
        actor, reason: job.autoRecoveries > 0 ? 'Run resumed after interruption' : 'Run started', fenceToken: lease.token,
        set: { runStartedAt: now, controlRequest: null, ...(job.startedAt ? {} : { startedAt: now }) },
      })
      if (!job) {
        log.warn('start_refused', 'Job state changed before the worker could start it')
        return
      }
    } else if (job.status === 'running' || job.status === 'pausing') {
      await audit(task.jobId, actor, 'Lease takeover: resuming after the previous worker stopped responding')
      await CrawlJob.updateOne(fenced(lease), { $set: { runStartedAt: now } })
    } else {
      return
    }

    log.info('run_start', `Run ${job.runNo} started by ${workerId}`)
    const { requeued } = await repo.recoverIntegrity(task.jobId, task.runNo)
    if (requeued) log.warn('recovery', `Integrity check re-queued ${requeued} URL(s) from an interrupted run`)

    const opts = job.options
    const scope = scopeFromJob(job)
    const startHost = new URL(job.origin).host.toLowerCase()

    // Robots must be verified at the start of every run (Discovery guardrails).
    const robots = await fetchRobots(job.origin, job.startUrl)
    await saveRobots(lease, robots, log, job.discovery?.robots?.sha256)
    const block = robotsBlocksCrawl(robots.info)
    if (block) {
      await endRun({ job, lease, log, actor } as RunState, 'paused', block)
      return
    }

    const restored = new Map<string, HostStateDto>()
    const excludedHosts = new Map<string, string>()
    for (const h of (job.hostStates ?? []) as HostStateDto[]) {
      restored.set(h.origin, h)
      if (h.excluded) excludedHosts.set(h.host, h.excluded)
    }

    const state: RunState = {
      job, lease, log, actor, scope, startHost,
      ignoreScheme: scope.schemes.length > 1,
      hosts: new Map(),
      excludedHosts,
      restored,
      hostCapLogged: false,
      skippedRecorded: 0,
      tracker: new TrapTracker(scope.mode === 'domain' ? DOMAIN.maxHosts : Infinity),
      frontierCount: 0,
      frontierLimit: frontierCap(opts.maxPages),
      attempted: await CrawlPage.countDocuments({ jobId: task.jobId, runNo: task.runNo }),
      okPages: await CrawlPage.countDocuments({ jobId: task.jobId, runNo: task.runNo, outcome: { $in: ['ok', 'unchanged'] } }),
      retriesUsed: job.retriesUsed ?? 0,
      retryBudget: jobRetryBudget(opts.maxPages),
      responseTimes: [],
      statusDist: { ...(job.metrics?.statusDistribution ?? {}) },
      consecutiveFailures: job.metrics?.consecutiveFailures ?? 0,
      recordHistory: [...(job.recordHistory ?? [])],
      anomalyPages: job.anomalyPages ?? 0,
      anomalies: [],
      prevPages: await repo.previousRunPages(task.jobId, task.runNo),
      runStartedAt: Date.now(),
    }
    state.hosts.set(job.origin, makeHost(state, job.origin, startHost, robots))

    await seedFrontier(state)
    ctx = await newIsolatedContext(scope, opts.pageTimeoutMs)
    const deadline = Date.now() + opts.maxDurationMin * 60_000 - (job.activeMsBefore ?? 0)
    let lastControl = 0

    for (;;) {
      if (abort.signal.aborted) throw new LeaseLostError()

      if (Date.now() - lastControl >= WORKER.controlPollMs) {
        lastControl = Date.now()
        const ctl = await CrawlJob.findById(task.jobId, { status: 1, controlRequest: 1, lease: 1 }).lean()
        if (!ctl || ctl.lease?.token !== lease.token) throw new LeaseLostError()
        if (ctl.controlRequest === 'stop') return void (await endRun(state, 'stopped', 'Stopped by user'))
        if (ctl.status === 'pausing') return void (await endRun(state, 'paused', 'Paused by user'))
      }
      if (Date.now() > deadline) return void (await endRun(state, 'completed', 'Maximum job duration reached'))
      if (state.attempted >= opts.maxPages) return void (await endRun(state, 'completed', 'Page limit reached'))

      const entry = await repo.claimNext(task.jobId, task.runNo, opts.pageTimeoutMs * 3)
      if (!entry) {
        const due = await repo.nextDueAt(task.jobId, task.runNo)
        if (!due) return void (await endRun(state, 'completed', 'All reachable pages crawled'))
        await sleep(Math.min(Math.max(due.getTime() - Date.now(), 200), 5_000), abort.signal)
        continue
      }

      const h = await hostFor(state, new URL(entry.url))
      if (!h.excluded && h.robots && (Date.now() - h.checkedAt > DISCOVERY.robotsRecheckMs || h.pagesSinceCheck >= DISCOVERY.robotsRecheckPages)) {
        const blocked = await recheckHostRobots(state, h)
        if (blocked) return void (await endRun(state, 'paused', blocked))
      }
      if (h.excluded) {
        await skipEntry(state, entry._id, 'host_excluded', h.excluded)
        continue
      }

      const breaker = await checkBreaker(h.host)
      if (!breaker.allow) {
        if (h.host === state.startHost) {
          if (breaker.kind === 'restricted') {
            return void (await endRun(state, 'needs_operator', `Access restrictions detected repeatedly on ${h.host}: ${breaker.reason ?? ''}`.trim()))
          }
          return void (await endRun(state, 'paused', `Circuit breaker open for ${h.host} (${breaker.kind}): ${breaker.reason ?? 'repeated failures'}`))
        }
        await excludeHost(state, h.host, `circuit breaker open (${breaker.kind}): ${breaker.reason ?? 'repeated failures'}`)
        await skipEntry(state, entry._id, 'host_excluded', h.excluded ?? 'host excluded')
        continue
      }

      if (!h.robots!.isAllowed(entry.url)) {
        await skipEntry(state, entry._id, 'robots_disallowed')
        continue
      }

      let slot: Slot | null = null
      let outcome: FetchOutcome
      try {
        slot = await acquireSlot(h.host, { minDelayMs: h.delayMs, concurrency: opts.concurrency, signal: abort.signal })
        outcome = await fetchPage(ctx, entry.url, { timeoutMs: opts.pageTimeoutMs, extraWaitMs: opts.extraWaitMs })
      } catch (err) {
        if (abort.signal.aborted) throw new LeaseLostError()
        const message = (err as Error).message ?? 'fetch failed'
        outcome = { kind: 'network_error', message: message.split('\n')[0].slice(0, 300) }
        // Browser or context died: start a fresh isolated context.
        if (/closed|crash|disconnected|Target page/i.test(message)) {
          await ctx.close()
          ctx = await newIsolatedContext(scope, opts.pageTimeoutMs)
        }
      } finally {
        if (slot) await releaseSlot(slot).catch(() => undefined)
      }
      h.pagesSinceCheck++

      const end = await handleOutcome(state, h, entry, outcome)
      if (end) return void (await endRun(state, end.status, end.reason))
      await saveMetrics(state)
    }
  } catch (err) {
    if (err instanceof LeaseLostError) {
      log.warn('lease_lost', 'Stopped: lease lost to another worker; no state changes made')
      return
    }
    log.error('run_failed', `Run failed: ${(err as Error).message}`)
    await transition(task.jobId, ['running', 'pausing'], 'failed', {
      actor, reason: 'Internal error during crawl (see logs)', fenceToken: lease.token,
      set: { stopReason: 'Internal error during crawl', controlRequest: null },
    }).catch(() => undefined)
  } finally {
    stopHeartbeat()
    if (ctx) await ctx.close()
    await releaseLease(lease).catch(() => undefined)
  }
}

// ── Steps ─────────────────────────────────────────────────────────────

async function saveRobots(lease: Lease, robots: RobotsPolicy, log: JobLogger, previousSha?: string) {
  const res = await CrawlJob.updateOne(fenced(lease), {
    $set: { 'discovery.robots': robots.info, lastRobotsCheckAt: new Date(), pagesSinceRobotsCheck: 0 },
  })
  if (res.matchedCount === 0) throw new LeaseLostError()
  if (previousSha && robots.info.sha256 && previousSha !== robots.info.sha256) {
    log.warn('robots_changed', 'robots.txt changed since the last check; new rules applied')
    await audit(lease.jobId, 'system', 'robots.txt changed; new rules applied')
  }
}

// ── Hosts ───────────────────────────────────────────────────────────

const escapeRe = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

function makeHost(s: RunState, origin: string, host: string, robots: RobotsPolicy | null, excluded?: string): HostState {
  const prev = s.restored.get(origin)
  const info = robots?.info
  const delayMs = Math.max(s.job.options.minDelayMs, (info?.crawlDelaySec ?? 0) * 1000)
  return {
    origin, host, robots, excluded, delayMs,
    checkedAt: Date.now(),
    pagesSinceCheck: 0,
    summary: {
      host, origin,
      robotsStatus: info?.status ?? prev?.robotsStatus ?? 'unavailable',
      robotsFetchedAt: info?.fetchedAt ?? prev?.robotsFetchedAt,
      robotsSha256: info?.sha256 ?? prev?.robotsSha256,
      crawlDelaySec: info?.crawlDelaySec,
      pages: prev?.pages ?? 0,
      excluded,
      firstSeenAt: prev?.firstSeenAt ?? new Date().toISOString(),
    },
  }
}

/** Non-start hosts: only an unreadable or access-restricted robots.txt excludes the whole host. */
function hostRobotsBlock(info: RobotsInfo): string | null {
  if (info.status === 'unavailable') return 'robots.txt could not be verified (server error or network failure)'
  if (info.status === 'forbidden') return 'robots.txt is access-restricted (401/403) — treated as disallow all'
  return null
}

/** Host state for a URL's origin; the first visit fetches that origin's robots.txt (and sitemaps in domain mode). */
async function hostFor(s: RunState, url: URL): Promise<HostState> {
  const existing = s.hosts.get(url.origin)
  if (existing) return existing
  const host = url.host.toLowerCase()
  const excluded = s.excludedHosts.get(host)
  if (excluded) {
    const h = makeHost(s, url.origin, host, null, excluded)
    s.hosts.set(url.origin, h)
    return h
  }
  const robots = await fetchRobots(url.origin, `${url.origin}/`)
  const h = makeHost(s, url.origin, host, robots)
  s.hosts.set(url.origin, h)
  s.log.info('host_robots', `New host ${host}: robots.txt ${robots.info.status}${robots.info.crawlDelaySec ? `, crawl-delay ${robots.info.crawlDelaySec}s` : ''}`)
  const block = hostRobotsBlock(robots.info)
  if (block) {
    await excludeHost(s, host, `robots.txt: ${block}`)
    return h
  }
  if (s.scope.mode === 'domain' && s.job.options.maxDepth >= 1) await seedHostSitemaps(s, h)
  await saveMetrics(s)
  return h
}

/** Excludes a (non-start) host for the rest of this run: its pending URLs are skipped with the reason. */
async function excludeHost(s: RunState, host: string, reason: string) {
  s.excludedHosts.set(host, reason)
  for (const h of s.hosts.values()) {
    if (h.host !== host) continue
    h.excluded = reason
    h.summary.excluded = reason
  }
  const skipped = await repo.skipHostPending(s.lease.jobId, s.job.runNo, host, reason)
  if (skipped) await bump(s, { 'counters.skipped': skipped })
  s.log.warn('host_excluded', `${host} excluded for this run: ${reason}${skipped ? ` (${skipped} pending URL(s) skipped)` : ''}`)
  await audit(s.lease.jobId, s.actor, `Host ${host} excluded for this run: ${reason}`)
  await saveMetrics(s)
}

async function skipEntry(s: RunState, entryId: unknown, outcome: string, lastError?: string) {
  await repo.setFrontierState(entryId as never, 'skipped', { outcome, lastError })
  await bump(s, { 'counters.skipped': 1 })
}

async function recheckHostRobots(s: RunState, h: HostState): Promise<string | null> {
  const isStart = h.origin === s.job.origin
  const previous = h.robots?.info.sha256
  const robots = await fetchRobots(h.origin, isStart ? s.job.startUrl : `${h.origin}/`)
  if (isStart) await saveRobots(s.lease, robots, s.log, previous)
  h.robots = robots
  h.checkedAt = Date.now()
  h.pagesSinceCheck = 0
  h.delayMs = Math.max(h.delayMs, s.job.options.minDelayMs, (robots.info.crawlDelaySec ?? 0) * 1000)
  Object.assign(h.summary, {
    robotsStatus: robots.info.status, robotsFetchedAt: robots.info.fetchedAt, robotsSha256: robots.info.sha256, crawlDelaySec: robots.info.crawlDelaySec,
  })
  if (isStart) {
    const block = robotsBlocksCrawl(robots.info)
    if (block) return `robots.txt re-check: ${block}`
  } else {
    const block = hostRobotsBlock(robots.info)
    if (block) {
      await excludeHost(s, h.host, `robots.txt re-check: ${block}`)
      return null
    }
  }
  if (previous !== robots.info.sha256) {
    if (!isStart) s.log.warn('robots_changed', `robots.txt for ${h.host} changed; new rules applied`)
    // Apply new disallow rules to everything still pending on this origin.
    const pending = await CrawlFrontier.find(
      { jobId: s.lease.jobId, runNo: s.job.runNo, state: 'pending', url: { $regex: `^${escapeRe(h.origin)}/` } },
      { url: 1 }
    ).lean()
    const disallowed = pending.filter(p => !robots.isAllowed(p.url)).map(p => p._id)
    if (disallowed.length) {
      await CrawlFrontier.updateMany({ _id: { $in: disallowed } }, { $set: { state: 'skipped', outcome: 'robots_disallowed' } })
      s.log.warn('robots_applied', `${disallowed.length} pending URL(s) on ${h.host} skipped after robots.txt change`)
    }
  }
  return null
}

function sitemapChildren(s: RunState): number {
  return DISCOVERY.maxChildSitemaps[s.scope.mode]
}

/** Accepts a discovered URL into a frontier batch if it passes trap, exclusion and known-robots checks. */
function acceptCandidate(s: RunState, u: URL): string | null {
  const reason = s.tracker.check(u)
  if (reason) {
    if (reason === 'too_many_hosts' && !s.hostCapLogged) {
      s.hostCapLogged = true
      s.log.warn('host_cap', `Host limit reached (${DOMAIN.maxHosts} hosts); links to further subdomains are not followed`)
    }
    return null
  }
  if (s.excludedHosts.has(u.host.toLowerCase())) return null
  const known = s.hosts.get(u.origin)
  if (known?.robots && !known.robots.isAllowed(u.href)) return null
  s.tracker.accept(u)
  return normalizeUrl(u, { ignoreScheme: s.ignoreScheme })
}

async function seedHostSitemaps(s: RunState, h: HostState) {
  const room = s.frontierLimit - s.frontierCount
  if (room <= 0 || !h.robots) return
  const candidates = h.robots.info.sitemaps.length ? h.robots.info.sitemaps : [`${h.origin}/sitemap.xml`]
  const sm = await readSitemaps(candidates, s.scope, room, sitemapChildren(s))
  const entries: repo.FrontierInsert[] = []
  for (const raw of sm.urls) {
    const u = new URL(raw)
    const key = acceptCandidate(s, u)
    if (key) entries.push({ url: u.href, normalizedUrl: key, depth: 1, parentUrl: 'sitemap' })
    if (entries.length >= room) break
  }
  const inserted = await repo.enqueueUrls(s.lease.jobId, s.job.runNo, entries)
  s.frontierCount += inserted
  if (inserted) await bump(s, { 'counters.queued': inserted })
  if (sm.found) s.log.info('sitemap', `Seeded ${inserted} URL(s) from the sitemap of ${h.host}${sm.sampled ? ' (sampled)' : ''}`)
}

async function seedFrontier(s: RunState) {
  const { jobId } = s.lease
  const runNo = s.job.runNo
  s.frontierCount = await repo.frontierSize(jobId, runNo)
  if (s.frontierCount > 0) {
    // Resume: rebuild trap counters from what was already accepted.
    const existing = await CrawlFrontier.find({ jobId, runNo }, { url: 1 }).lean()
    for (const e of existing) {
      try {
        s.tracker.accept(new URL(e.url))
      } catch {
        // ignore
      }
    }
    return
  }
  const start = parseHttpUrl(s.job.startUrl)
  const entries: repo.FrontierInsert[] = [{ url: start.href, normalizedUrl: normalizeUrl(start, { ignoreScheme: s.ignoreScheme }), depth: 0 }]
  s.tracker.accept(start)

  const startHost = s.hosts.get(s.job.origin)!
  const robots = startHost.robots!
  const sitemapCandidates = robots.info.sitemaps.length ? robots.info.sitemaps : [`${s.job.origin}/sitemap.xml`]
  if (s.job.options.maxDepth >= 1) {
    const sm = await readSitemaps(sitemapCandidates, s.scope, s.frontierLimit, sitemapChildren(s))
    for (const raw of sm.urls) {
      const u = new URL(raw)
      const key = acceptCandidate(s, u)
      if (key) entries.push({ url: u.href, normalizedUrl: key, depth: 1, parentUrl: 'sitemap' })
      if (entries.length >= s.frontierLimit) break
    }
    if (sm.found) s.log.info('sitemap', `Seeded ${entries.length - 1} URL(s) from sitemap${sm.sampled ? ' (sampled)' : ''}`)
  }
  const inserted = await repo.enqueueUrls(jobId, runNo, entries)
  s.frontierCount += inserted
  await bump(s, { 'counters.queued': inserted })
}

async function discoverLinks(s: RunState, pageUrl: string, depth: number, links: { href: string; rel: string }[]): Promise<number> {
  if (depth >= s.job.options.maxDepth || s.frontierCount >= s.frontierLimit) return 0
  const entries: repo.FrontierInsert[] = []
  const blocked: repo.FrontierInsert[] = []
  const seen = new Set<string>()
  // rel=next first: pagination is the most valuable discovery path.
  const ordered = [...links].sort((a, b) => Number(b.rel.includes('next')) - Number(a.rel.includes('next')))
  for (const l of ordered) {
    if (s.frontierCount + entries.length >= s.frontierLimit) break
    let u: URL
    try {
      u = parseHttpUrl(l.href, pageUrl)
    } catch {
      continue
    }
    if (!inScope(u, s.scope)) continue // out-of-scope links are recorded as data, never enqueued
    const n = normalizeUrl(u, { ignoreScheme: s.ignoreScheme })
    if (seen.has(n)) continue
    seen.add(n)
    // robots.txt-disallowed links are recorded as skipped (visible in "All URLs"), never fetched.
    const known = s.hosts.get(u.origin)
    if (known?.robots && !known.robots.isAllowed(u.href)) {
      if (s.skippedRecorded < FRONTIER.maxSize) blocked.push({ url: u.href, normalizedUrl: n, depth: depth + 1, parentUrl: pageUrl })
      continue
    }
    const key = acceptCandidate(s, u)
    if (!key) continue
    entries.push({ url: u.href, normalizedUrl: key, depth: depth + 1, parentUrl: pageUrl })
  }
  if (blocked.length) s.skippedRecorded += await repo.recordSkippedUrls(s.lease.jobId, s.job.runNo, blocked, 'robots_disallowed', 'Disallowed by robots.txt')
  const inserted = await repo.enqueueUrls(s.lease.jobId, s.job.runNo, entries)
  s.frontierCount += inserted
  return inserted
}

interface EndSignal {
  status: EndStatus
  reason: string
}

async function handleOutcome(s: RunState, h: HostState, entry: Awaited<ReturnType<typeof repo.claimNext>> & object, outcome: FetchOutcome): Promise<EndSignal | null> {
  const isStartHost = h.host === s.startHost
  const { jobId } = s.lease
  const runNo = s.job.runNo
  const opts = s.job.options
  const base: repo.PageMeta = {
    jobId, runNo, normalizedUrl: entry.normalizedUrl, url: entry.url, depth: entry.depth, attempts: entry.attempts, outcome: 'failed',
  }
  const statusKey = 'status' in outcome ? String(outcome.status) : outcome.kind
  s.statusDist[statusKey] = (s.statusDist[statusKey] ?? 0) + 1

  const finalizeFailure = async (outcomeName: repo.PageMeta['outcome'], error: string, httpStatus?: number, counter = 'counters.failed') => {
    await repo.savePageFetched({ ...base, outcome: outcomeName, error, httpStatus }, null)
    await repo.markPageProcessed(jobId, runNo, entry.normalizedUrl, 0, false)
    await repo.setFrontierState(entry._id, outcomeName === 'skipped' || outcomeName === 'out_of_scope' ? 'skipped' : 'failed', { outcome: outcomeName, lastError: error })
    s.attempted++
    await bump(s, { [counter]: 1, 'counters.fetched': 1 })
  }

  const scheduleRetry = async (error: string, retryAfterMs: number | null): Promise<boolean> => {
    if (entry.attempts > opts.maxRetriesPerUrl || s.retriesUsed >= s.retryBudget) return false
    const wait = retryDelay(entry.attempts, h.delayMs, retryAfterMs)
    await repo.rescheduleFrontier(entry._id, new Date(Date.now() + wait), error, false)
    s.retriesUsed++
    await bump(s, { 'counters.retries': 1, retriesUsed: 1 })
    s.log.warn('retry', `${error} — retry ${entry.attempts}/${opts.maxRetriesPerUrl} in ${Math.round(wait / 1000)}s`, entry.url)
    return true
  }

  /** Breaker opened: the start host ends the run as before; any other host is excluded and the crawl goes on. */
  const onBreakerOpen = async (end: EndSignal, hostReason: string): Promise<EndSignal | null> => {
    if (isStartHost) return end
    await excludeHost(s, h.host, hostReason)
    return null
  }

  switch (outcome.kind) {
    case 'ok': {
      await recordSuccess(h.host)
      s.consecutiveFailures = 0

      // A redirect that lands on a page this run already crawled is not processed twice.
      let finalKey = entry.normalizedUrl
      try {
        finalKey = normalizeUrl(new URL(outcome.finalUrl), { ignoreScheme: s.ignoreScheme })
      } catch {
        // keep the entry key
      }
      if (finalKey !== entry.normalizedUrl) {
        if (await repo.pageCrawled(jobId, runNo, finalKey)) {
          s.log.info('duplicate', `Redirects to ${outcome.finalUrl}, which was already crawled`, entry.url)
          await finalizeFailure('skipped', `Duplicate: redirects to ${outcome.finalUrl} (already crawled)`, outcome.status, 'counters.skipped')
          return null
        }
        await repo.markReachedViaRedirect(jobId, runNo, { url: outcome.finalUrl, normalizedUrl: finalKey, depth: entry.depth }, entry.url)
      }
      s.responseTimes.push(outcome.elapsedMs)
      if (s.responseTimes.length > 500) s.responseTimes.shift()

      const prev = s.prevPages.get(entry.normalizedUrl)
      const unchanged = !!(prev?.contentHash && prev.contentHash === outcome.contentHash)
      const structureChanged = !!(prev?.structureSignature && outcome.structureSignature && prev.structureSignature !== outcome.structureSignature)
      if (structureChanged) s.log.warn('structure_changed', 'Page structure differs from the previous run', entry.url)

      // JSON bodies are stored as text: arbitrary API keys ($-prefixed, dotted) are unsafe as Mongo field names.
      const raw = outcome.pageKind === 'html' ? { kind: 'html', ...outcome.html } : { kind: 'json', body: JSON.stringify(outcome.json) }
      const rawJson = JSON.stringify(raw)
      const rawPayload = rawJson.length > MAX_RAW_BYTES ? { kind: outcome.pageKind, truncated: true, bytes: rawJson.length } : raw

      await repo.savePageFetched({
        ...base, outcome: unchanged ? 'unchanged' : 'ok', httpStatus: outcome.status, finalUrl: outcome.finalUrl, contentType: outcome.contentType,
        kind: outcome.pageKind, elapsedMs: outcome.elapsedMs, title: outcome.html?.title, contentHash: outcome.contentHash,
        structureSignature: outcome.structureSignature, structureChanged, version: prev ? (unchanged ? prev.version : prev.version + 1) : 1,
      }, rawPayload)

      const seqBase = s.attempted * 100_000
      let unique = 0
      let inserted = 0
      let duplicates = 0
      let invalid = 0
      if (unchanged) {
        const r = await repo.copyUnchangedRecords(jobId, runNo, entry, seqBase)
        unique = r.total
        inserted = r.inserted
        duplicates = r.duplicates
      } else {
        const records = processPage({
          pageUrl: outcome.finalUrl, origin: s.job.origin, isInternal: u => inScope(u, s.scope), html: outcome.html,
          json: outcome.pageKind === 'json' ? outcome.json : undefined, include: opts.include, maskPersonalData: opts.maskPersonalData,
        })
        const r = await repo.saveRecords(jobId, runNo, entry, records, seqBase)
        unique = new Set(records.map(x => x.recordHash)).size
        inserted = r.inserted
        duplicates = r.duplicates + (records.length - unique)
        invalid = records.filter(x => !x.valid).length
      }

      const anomaly = isRecordDropAnomaly(s.recordHistory, unique, QUALITY.anomalyDropRatio, QUALITY.anomalyWarmupPages)
      s.recordHistory = [...s.recordHistory, unique].slice(-20)
      if (anomaly) {
        s.anomalyPages++
        s.log.warn('extraction_anomaly', `Only ${unique} record(s) extracted — well below the recent average`, entry.url)
      }
      await repo.markPageProcessed(jobId, runNo, entry.normalizedUrl, unique, anomaly)

      let discovered = 0
      if (outcome.pageKind === 'html' && outcome.html) {
        // Embedded frames and form targets are listed in the data, never followed.
        const followable = outcome.html.links.filter(l => FOLLOWABLE_LINK_KINDS.has(l.kind ?? 'link'))
        discovered = await discoverLinks(s, outcome.finalUrl, entry.depth, followable)
      }
      await repo.setFrontierState(entry._id, 'done', { outcome: unchanged ? 'unchanged' : 'ok' })
      s.attempted++
      s.okPages++
      h.summary.pages++
      await bump(s, {
        'counters.fetched': 1, 'counters.succeeded': 1, 'counters.records': inserted, 'counters.invalidRecords': invalid,
        'counters.duplicateRecords': duplicates, 'counters.queued': discovered,
      })

      if (s.okPages >= QUALITY.anomalyWarmupPages * 2 && s.anomalyPages / s.okPages > QUALITY.anomalyPauseRatio) {
        s.anomalies.push('Records per page dropped sharply on most pages')
        return { status: 'paused', reason: 'Extraction anomaly: records per page dropped sharply — the site structure may have changed' }
      }
      return null
    }

    case 'restricted': {
      s.log.warn('restricted', `Access restriction: ${outcome.reason} (not bypassed)`, entry.url)
      await finalizeFailure('restricted', outcome.reason, outcome.status, 'counters.restricted')
      const br = await recordFailure(h.host, 'restricted', outcome.reason)
      if (br.state === 'open') {
        return onBreakerOpen(
          { status: 'needs_operator', reason: `Access restrictions detected repeatedly (${outcome.reason}). Review the site's access policy before continuing.` },
          `access restrictions detected repeatedly (${outcome.reason}); not bypassed`
        )
      }
      return null
    }

    case 'rate_limited': {
      const penalty = await penalize(h.host, outcome.retryAfterMs, h.delayMs)
      // Frequency never increases after failures: adopt the penalty as this host's new floor for the run.
      h.delayMs = Math.max(h.delayMs, penalty)
      await bump(s, { 'counters.rateLimited': 1 })
      const br = await recordFailure(h.host, 'rate', `HTTP ${outcome.status}`)
      s.log.warn('rate_limited', `HTTP ${outcome.status}${outcome.retryAfterMs ? `, Retry-After ${Math.round(outcome.retryAfterMs / 1000)}s` : ''}`, entry.url)
      const retried = await scheduleRetry(`HTTP ${outcome.status}`, outcome.retryAfterMs ?? penalty)
      if (!retried) await finalizeFailure('failed', `HTTP ${outcome.status} (rate limited)`, outcome.status)
      if (br.state === 'open') {
        return onBreakerOpen(
          { status: 'paused', reason: `Rate limited repeatedly by ${h.host} (HTTP ${outcome.status}) — paused to protect the site` },
          `rate limited repeatedly (HTTP ${outcome.status})`
        )
      }
      return null
    }

    case 'network_error':
    case 'http_error': {
      const retryable = outcome.kind === 'network_error' || outcome.retryable
      const error = outcome.kind === 'network_error' ? outcome.message : `HTTP ${outcome.status}`
      if (!retryable) {
        // A clean 4xx means the site is responding; it does not count against the breaker.
        await recordSuccess(h.host)
        await finalizeFailure('failed', error, outcome.kind === 'http_error' ? outcome.status : undefined)
        return null
      }
      s.consecutiveFailures++
      const br = await recordFailure(h.host, 'network', error)
      const retried = await scheduleRetry(error, null)
      if (!retried) await finalizeFailure('failed', `${error} (retries exhausted)`, outcome.kind === 'http_error' ? outcome.status : undefined)
      if (br.state === 'open') {
        return onBreakerOpen({ status: 'paused', reason: `Repeated network/server failures on ${h.host}: ${error}` }, `repeated network/server failures: ${error}`)
      }
      return null
    }

    case 'security': {
      s.log.error('security_violation', `Blocked by URL guard: ${outcome.message}`, entry.url)
      await finalizeFailure('failed', `Security restriction: ${outcome.message}`)
      // Processing stops where the restriction triggered: the whole job for the start host, that host otherwise.
      return onBreakerOpen(
        { status: 'needs_operator', reason: `Security restriction triggered (${outcome.message}). Crawling stopped for review.` },
        `security restriction: ${outcome.message}`
      )
    }

    case 'out_of_scope':
      s.log.warn('out_of_scope', `Redirected outside the allowed site (${new URL(outcome.target).origin}); not followed`, entry.url)
      await finalizeFailure('out_of_scope', `Redirect to ${outcome.target}`, undefined, 'counters.skipped')
      return null

    case 'too_large':
      await finalizeFailure('failed', 'Response too large')
      return null

    case 'not_html':
      await finalizeFailure('skipped', `Unsupported content type ${outcome.contentType}`, outcome.status, 'counters.skipped')
      return null
  }
}

async function bump(s: RunState, inc: Record<string, number>) {
  const filtered = Object.fromEntries(Object.entries(inc).filter(([, v]) => v !== 0))
  if (!Object.keys(filtered).length) return
  const res = await CrawlJob.updateOne(fenced(s.lease), { $inc: filtered })
  if (res.matchedCount === 0) throw new LeaseLostError()
}

async function saveMetrics(s: RunState) {
  const minutes = Math.max((Date.now() - s.runStartedAt) / 60_000, 1 / 60)
  const res = await CrawlJob.updateOne(fenced(s.lease), {
    $set: {
      metrics: {
        statusDistribution: s.statusDist,
        responseTimeP50: percentile(s.responseTimes, 50),
        responseTimeP95: percentile(s.responseTimes, 95),
        consecutiveFailures: s.consecutiveFailures,
        pagesPerMin: Math.round((s.attempted / minutes) * 10) / 10,
        recordsPerPage: s.recordHistory.length ? Math.round((s.recordHistory.reduce((a, b) => a + b, 0) / s.recordHistory.length) * 10) / 10 : 0,
      },
      recordHistory: s.recordHistory,
      anomalyPages: s.anomalyPages,
      hostStates: [...s.hosts.values()].map(h => h.summary).slice(0, DOMAIN.maxHostStates),
    },
  })
  if (res.matchedCount === 0) throw new LeaseLostError()
}

async function endRun(s: Pick<RunState, 'job' | 'lease' | 'log' | 'actor'> & Partial<RunState>, status: EndStatus, reason: string) {
  const { jobId } = s.lease
  const fresh = await CrawlJob.findById(jobId, { activeMsBefore: 1, runStartedAt: 1 }).lean()
  const activeMs = (fresh?.activeMsBefore ?? 0) + (fresh?.runStartedAt ? Date.now() - new Date(fresh.runStartedAt).getTime() : 0)
  const quality = await computeQuality(jobId, s.job.runNo, s.anomalies ?? [])
  const set: Record<string, unknown> = { activeMsBefore: activeMs, quality, controlRequest: null, stopReason: reason }
  if (status === 'completed' || status === 'stopped' || status === 'failed') set.completedAt = new Date()
  if (status === 'needs_operator') set.operatorReason = reason
  if (s.statusDist) await saveMetrics(s as RunState).catch(() => undefined)
  const updated = await transition(jobId, ['running', 'pausing'], status, { actor: s.actor, reason, fenceToken: s.lease.token, set })
  if (!updated) throw new LeaseLostError()
  const level = status === 'completed' ? 'info' : 'warn'
  s.log[level]('run_end', `Run ended: ${status} — ${reason}`)
}
