// Server only. Job operations behind the API routes (validation of state, ownership,
// idempotency, enqueueing). Routes stay thin; all rules live here.
import mongoose from 'mongoose'
import { z } from 'zod'
import { ApiError, notFound } from '@/lib/apiGuard'
import type { AuthUser } from '@/lib/auth'
import { canAccess } from '@/lib/auth'
import { CrawlExport, type ICrawlExport } from '@/models/CrawlExport'
import { CrawlJob, EMPTY_COUNTERS, EMPTY_METRICS, type ICrawlJob } from '@/models/CrawlJob'
import { CrawlLog } from '@/models/CrawlLog'
import { CrawlPage } from '@/models/CrawlPage'
import type { CrawlOptions, ExportDto, HostStateDto, JobAction, JobDetailDto, JobSummaryDto, SheetKey, UrlScheme } from '@/types/crawl'
import { ALL_INCLUDE, CAPS, DEFAULT_OPTIONS, DISCOVERY, RECRAWL_MIN_INTERVAL_MS, RETENTION } from '../config'
import { resetBreaker } from '../control/circuitBreaker'
import { transition, audit } from '../control/stateMachine'
import { ACTION_FROM, ACTIVE } from '../control/stateRules'
import { discover, discoveryAllowsStart } from '../discovery/discover'
import { SHEET_ORDER } from '../export/sheetModel'
import { getQueue } from '../queue/bullmqQueue'
import { suggestDomain, validateDomain } from '../security/urlGuard'
import { cascadeDeleteJob } from '../storage/repo'

// ── Schemas (strict) ─────────────────────────────────────────────────────

export const DiscoverSchema = z.object({
  url: z.string().min(1).max(2048),
  pathPrefix: z.string().max(512).regex(/^\/[^\s]*$/, 'must start with /').optional(),
}).strict()

export const OptionsSchema = z.object({
  scopeMode: z.enum(['site', 'domain']),
  domain: z.string().min(1).max(253).optional(),
  schemes: z.array(z.enum(['https', 'http'])).min(1).max(2).refine(v => new Set(v).size === v.length, 'duplicate protocol'),
  maxPages: z.number().int().min(1).max(CAPS.maxPages),
  maxDepth: z.number().int().min(0).max(CAPS.maxDepth),
  maxDurationMin: z.number().int().min(1).max(CAPS.maxDurationMin),
  minDelayMs: z.number().int().min(CAPS.minDelayMsFloor).max(CAPS.minDelayMsCeil),
  concurrency: z.number().int().min(1).max(CAPS.concurrency),
  pageTimeoutMs: z.number().int().min(CAPS.pageTimeoutMsFloor).max(CAPS.pageTimeoutMs),
  maxRetriesPerUrl: z.number().int().min(0).max(CAPS.maxRetriesPerUrl),
  include: z.array(z.enum(['tables', 'text', 'links', 'images'])).min(1).max(4),
  maskPersonalData: z.boolean(),
  extraWaitMs: z.number().int().min(0).max(CAPS.extraWaitMs),
}).strict()

export const StartSchema = z.object({
  options: OptionsSchema.partial().strict().optional(),
  acknowledgeTerms: z.literal(true, { message: 'You must confirm you are authorized to collect this data' }),
}).strict()

export const ActionSchema = z.object({ action: z.enum(['pause', 'resume', 'stop', 'acknowledge', 'recrawl']) }).strict()

export const ExportSchema = z.object({
  sheets: z.array(z.enum(SHEET_ORDER as [SheetKey, ...SheetKey[]])).min(1).max(SHEET_ORDER.length),
  includeSensitive: z.boolean().default(false),
}).strict()

const schemeOf = (origin: string) => new URL(origin).protocol.slice(0, -1) as UrlScheme

/** Jobs created before scope options existed read as site mode on their origin's scheme. */
function withScopeDefaults(options: CrawlOptions, origin: string): CrawlOptions {
  return { ...options, scopeMode: options.scopeMode ?? 'site', schemes: options.schemes?.length ? options.schemes : [schemeOf(origin)] }
}

/** Cross-field rules: start scheme allowed; whole-domain scope is a real domain containing the start host. */
function validateScopeOptions(options: CrawlOptions, origin: string) {
  const start = new URL(origin)
  if (!options.schemes.includes(schemeOf(origin))) {
    throw new ApiError(400, `The start URL uses ${schemeOf(origin)}, so that protocol must be allowed.`, 'invalid_options')
  }
  if (options.scopeMode === 'domain') {
    options.domain = validateDomain(options.domain || suggestDomain(start.hostname), start.hostname)
  } else {
    delete options.domain
  }
}

// ── DTOs ─────────────────────────────────────────────────────────────────

const iso = (d?: Date | null) => (d ? new Date(d).toISOString() : undefined)

export function toSummary(job: ICrawlJob): JobSummaryDto {
  return {
    id: String(job._id), ownerId: job.ownerId, startUrl: job.startUrl, origin: job.origin, suggestedDomain: suggestDomain(new URL(job.origin).hostname),
    status: job.status, runNo: job.runNo,
    options: withScopeDefaults(job.options, job.origin), discovery: job.discovery, counters: { ...EMPTY_COUNTERS, ...job.counters }, metrics: { ...EMPTY_METRICS, ...job.metrics },
    quality: job.quality, stopReason: job.stopReason, operatorReason: job.operatorReason, controlRequestPending: job.controlRequest === 'stop', termsAcknowledgedAt: iso(job.termsAck?.at),
    createdAt: iso(job.createdAt)!, startedAt: iso(job.startedAt), completedAt: iso(job.completedAt), updatedAt: iso(job.updatedAt)!,
  }
}

export async function toDetail(job: ICrawlJob): Promise<JobDetailDto> {
  const jobId = String(job._id)
  const [logs, pages] = await Promise.all([
    CrawlLog.find({ jobId }).sort({ at: -1 }).limit(100).lean(),
    CrawlPage.find({ jobId, runNo: job.runNo }).sort({ fetchedAt: -1 }).limit(50).lean(),
  ])
  return {
    ...toSummary(job),
    hosts: (job.hostStates ?? []) as HostStateDto[],
    auditTrail: job.auditTrail.slice(-50).map(a => ({ at: new Date(a.at).toISOString(), actor: a.actor, from: a.from, to: a.to, reason: a.reason })),
    logs: logs.map(l => ({ at: l.at.toISOString(), level: l.level, event: l.event, url: l.url, message: l.message })),
    recentPages: pages.map(p => ({
      url: p.url, depth: p.depth, httpStatus: p.httpStatus, state: p.state, outcome: p.outcome,
      fetchedAt: p.fetchedAt?.toISOString(), title: p.title, error: p.error,
    })),
  }
}

export function toExportDto(e: ICrawlExport): ExportDto {
  return {
    id: String(e._id), jobId: e.jobId, status: e.status, sheets: e.sheets, includeSensitive: e.includeSensitive, fileName: e.fileName,
    sizeBytes: e.sizeBytes, sha256: e.sha256, rowCounts: e.rowCounts, error: e.error,
    createdAt: e.createdAt.toISOString(), expiresAt: e.expiresAt.toISOString(),
  }
}

// ── Access ───────────────────────────────────────────────────────────────

export async function getAccessibleJob(user: AuthUser, id: string): Promise<ICrawlJob> {
  if (!mongoose.isValidObjectId(id)) throw notFound()
  const job = await CrawlJob.findById(id)
  if (!job || !canAccess(user, job.ownerId)) throw notFound()
  return job
}

export async function listJobs(user: AuthUser, all: boolean): Promise<JobSummaryDto[]> {
  const filter = user.isAdmin && all ? {} : { ownerId: user.userId }
  const jobs = await CrawlJob.find(filter, { auditTrail: 0, idempotency: 0 }).sort({ createdAt: -1 }).limit(100)
  return jobs.map(toSummary)
}

// ── Idempotency ──────────────────────────────────────────────────────────

function replay(job: ICrawlJob, key: string | undefined, action: string): Record<string, unknown> | null {
  if (!key) return null
  const hit = job.idempotency?.find(e => e.key === key && e.action === action)
  return hit ? hit.result : null
}

const idemPush = (key: string | undefined, action: string, result: Record<string, unknown>) =>
  key ? { idempotency: { $each: [{ key, action, result, at: new Date() }], $slice: -50 } } : undefined

async function enqueue(job: ICrawlJob): Promise<void> {
  const qid = await getQueue().enqueueCrawl({ jobId: String(job._id), runNo: job.runNo }, `r${job.runNo}-v${job.stateVersion}`)
  await CrawlJob.updateOne({ _id: job._id }, { $set: { queueJobId: qid } })
}

// ── Operations ───────────────────────────────────────────────────────────

export async function discoverAndCreate(user: AuthUser, input: z.infer<typeof DiscoverSchema>): Promise<ICrawlJob> {
  const report = await discover(input.url, input.pathPrefix)
  const now = new Date()
  return CrawlJob.create({
    ownerId: user.userId,
    startUrl: report.finalUrl,
    origin: report.origin,
    pathPrefix: input.pathPrefix,
    status: 'discovered',
    stateVersion: 0,
    runNo: 0,
    options: { ...DEFAULT_OPTIONS, include: [...ALL_INCLUDE], schemes: [schemeOf(report.origin)] },
    discovery: report,
    discoveredAt: now,
    counters: { ...EMPTY_COUNTERS },
    metrics: { ...EMPTY_METRICS },
    auditTrail: [{ at: now, actor: `user:${user.userId}`, from: null, to: 'discovered', reason: `Discovery: ${report.verdict}` }],
  })
}

export async function startJob(user: AuthUser, job: ICrawlJob, input: z.infer<typeof StartSchema>, key?: string): Promise<Record<string, unknown>> {
  const prior = replay(job, key, 'start')
  if (prior) return prior
  if (job.status !== 'discovered') throw new ApiError(409, 'This job has already been started.', 'conflict')

  // Stale discovery is re-validated before a job may start.
  let report = job.discovery
  if (Date.now() - new Date(report.discoveredAt).getTime() > DISCOVERY.staleAfterMs) {
    report = await discover(job.startUrl, job.pathPrefix)
    await CrawlJob.updateOne({ _id: job._id }, { $set: { discovery: report, discoveredAt: new Date() } })
    await audit(String(job._id), `user:${user.userId}`, `Discovery re-validated (stale): ${report.verdict}`)
  }
  if (!discoveryAllowsStart(report)) {
    throw new ApiError(409, 'Crawling is not allowed for this site.', 'discovery_blocked', report.reasons)
  }

  const options: CrawlOptions = { ...withScopeDefaults(job.options, job.origin), ...(input.options ?? {}) }
  OptionsSchema.parse(options)
  validateScopeOptions(options, job.origin)
  // Only admins may switch off personal-data masking.
  if (!user.isAdmin) options.maskPersonalData = true

  const result = { status: 'queued', runNo: 1 }
  const updated = await transition(String(job._id), ['discovered'], 'queued', {
    actor: `user:${user.userId}`, reason: 'Started by user', expectVersion: job.stateVersion,
    set: { options, termsAck: { by: user.userId, at: new Date() }, runNo: 1, hostStates: [] },
  })
  if (!updated) {
    const fresh = await CrawlJob.findById(job._id)
    const again = fresh && replay(fresh, key, 'start')
    if (again) return again
    throw new ApiError(409, 'This job was started by another request.', 'conflict')
  }
  if (key) await CrawlJob.updateOne({ _id: job._id }, { $push: idemPush(key, 'start', result)! })
  await enqueue(updated)
  return result
}

export async function applyAction(user: AuthUser, job: ICrawlJob, action: JobAction, key?: string): Promise<Record<string, unknown>> {
  const prior = replay(job, key, action)
  if (prior) return prior
  if (!ACTION_FROM[action].includes(job.status)) {
    throw new ApiError(409, `Cannot ${action} a job that is ${job.status.replace('_', ' ')}.`, 'conflict')
  }
  const jobId = String(job._id)
  const actor = `user:${user.userId}`
  const base = { actor, expectVersion: job.stateVersion }
  let updated: ICrawlJob | null = null
  let needsEnqueue = false

  switch (action) {
    case 'pause':
      updated = job.status === 'queued'
        ? await transition(jobId, ['queued'], 'paused', { ...base, reason: 'Paused by user before start' })
        : await transition(jobId, ['running'], 'pausing', { ...base, reason: 'Pause requested by user' })
      break
    case 'resume':
      updated = await transition(jobId, ['paused', 'interrupted', 'failed'], 'queued', {
        ...base, reason: 'Resumed by user', set: { controlRequest: null, autoRecoveries: 0 }, unset: ['stopReason'],
      })
      needsEnqueue = true
      break
    case 'acknowledge':
      await resetBreaker(new URL(job.origin).host)
      updated = await transition(jobId, ['needs_operator'], 'queued', {
        ...base, reason: `Operator acknowledged: ${job.operatorReason ?? 'restriction'}`,
        set: { controlRequest: null, autoRecoveries: 0 }, unset: ['operatorReason', 'stopReason'],
      })
      needsEnqueue = true
      break
    case 'stop':
      if (job.status === 'running' || job.status === 'pausing') {
        // The worker sees the request at its next control check and stops cleanly.
        const res = await CrawlJob.updateOne(
          { _id: jobId, status: job.status, stateVersion: job.stateVersion },
          { $set: { controlRequest: 'stop' }, $push: { auditTrail: { $each: [{ at: new Date(), actor, from: job.status, to: job.status, reason: 'Stop requested by user' }], $slice: -500 } } }
        )
        updated = res.modifiedCount ? await CrawlJob.findById(jobId) : null
      } else {
        updated = await transition(jobId, ['queued', 'paused', 'interrupted', 'needs_operator'], 'stopped', {
          ...base, reason: 'Stopped by user', set: { completedAt: new Date(), stopReason: 'Stopped by user', controlRequest: null },
        })
      }
      break
    case 'recrawl': {
      const since = job.completedAt ? Date.now() - new Date(job.completedAt).getTime() : Infinity
      if (since < RECRAWL_MIN_INTERVAL_MS) {
        const mins = Math.ceil((RECRAWL_MIN_INTERVAL_MS - since) / 60_000)
        throw new ApiError(409, `Re-crawl is allowed once an hour per job. Try again in ${mins} min.`, 'too_soon')
      }
      updated = await transition(jobId, ['completed'], 'queued', {
        ...base, reason: `Incremental re-crawl (run ${job.runNo + 1})`,
        inc: { runNo: 1 },
        set: {
          counters: { ...EMPTY_COUNTERS }, metrics: { ...EMPTY_METRICS }, activeMsBefore: 0, retriesUsed: 0, autoRecoveries: 0,
          recordHistory: [], anomalyPages: 0, controlRequest: null, hostStates: [],
        },
        unset: ['completedAt', 'stopReason', 'quality', 'startedAt'],
      })
      needsEnqueue = true
      break
    }
  }

  if (!updated) {
    const fresh = await CrawlJob.findById(jobId)
    const again = fresh && replay(fresh, key, action)
    if (again) return again
    throw new ApiError(409, 'The job changed while processing your request. Refresh and try again.', 'conflict')
  }
  const result = { status: updated.status, runNo: updated.runNo }
  if (key) await CrawlJob.updateOne({ _id: jobId }, { $push: idemPush(key, action, result)! })
  if (needsEnqueue) await enqueue(updated)
  return result
}

export async function deleteJob(user: AuthUser, job: ICrawlJob): Promise<Record<string, number>> {
  if (ACTIVE.includes(job.status)) throw new ApiError(409, 'Stop the job before deleting it.', 'conflict')
  await getQueue().removeCrawlEntries(String(job._id)).catch(() => undefined)
  return cascadeDeleteJob(String(job._id), `user:${user.userId}`)
}

export async function createExport(user: AuthUser, job: ICrawlJob, input: z.infer<typeof ExportSchema>, key?: string): Promise<ICrawlExport> {
  if (job.status === 'discovered') throw new ApiError(409, 'Nothing to export yet — start the crawl first.', 'conflict')
  if (input.includeSensitive && !user.isAdmin) throw new ApiError(403, 'Only administrators may export unmasked personal data.', 'forbidden')
  if (key) {
    const existing = await CrawlExport.findOne({ jobId: String(job._id), idempotencyKey: key })
    if (existing) return existing
  }
  const now = new Date()
  const host = new URL(job.origin).hostname.replace(/[^A-Za-z0-9.-]/g, '_')
  let exp: ICrawlExport
  try {
    exp = await CrawlExport.create({
      jobId: String(job._id), runNo: job.runNo, ownerId: job.ownerId, createdBy: user.userId, status: 'queued',
      sheets: input.sheets, includeSensitive: input.includeSensitive,
      fileName: `crawl-${host}-${now.toISOString().slice(0, 10)}${input.includeSensitive ? '-UNMASKED' : ''}.xlsx`,
      idempotencyKey: key, createdAt: now,
      expiresAt: new Date(now.getTime() + RETENTION.exportsDays * 86_400_000),
      purgeAt: new Date(now.getTime() + (RETENTION.exportsDays + 1) * 86_400_000),
    })
  } catch (err) {
    if ((err as { code?: number }).code === 11000 && key) {
      const existing = await CrawlExport.findOne({ jobId: String(job._id), idempotencyKey: key })
      if (existing) return existing
    }
    throw err
  }
  if (input.includeSensitive) await audit(String(job._id), `user:${user.userId}`, `Export with UNMASKED personal data requested (${String(exp._id)})`)
  await getQueue().enqueueExport({ exportId: String(exp._id) })
  return exp
}

export async function getAccessibleExport(user: AuthUser, id: string): Promise<ICrawlExport> {
  if (!mongoose.isValidObjectId(id)) throw notFound()
  const exp = await CrawlExport.findById(id)
  if (!exp || !canAccess(user, exp.ownerId)) throw notFound()
  // Unmasked exports are only downloadable by admins, even for the job owner.
  if (exp.includeSensitive && !user.isAdmin) throw notFound()
  return exp
}
