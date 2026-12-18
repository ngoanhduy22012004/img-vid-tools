// Server only. Idempotent persistence for the crawl pipeline (Data Persistence guardrails).
// Commit order per page (no multi-document transaction needed):
//   1. raw page upsert           (crawl_raw_pages)
//   2. page metadata 'fetched'   (crawl_pages)
//   3. records upsert            (crawl_records, unique per job/run/type/hash)
//   4. page 'processed' + count  (commit marker)
//   5. frontier entry 'done'
// Every step is an upsert on a unique key, so retries and recovery never duplicate data.
import fs from 'node:fs/promises'
import path from 'node:path'
import { CrawlDeletion } from '@/models/CrawlDeletion'
import { CrawlExport } from '@/models/CrawlExport'
import { CrawlFrontier, type FrontierState, type ICrawlFrontier } from '@/models/CrawlFrontier'
import { CrawlJob } from '@/models/CrawlJob'
import { CrawlLog } from '@/models/CrawlLog'
import { CrawlPage, type PageOutcome } from '@/models/CrawlPage'
import { CrawlRawPage } from '@/models/CrawlRawPage'
import { CrawlRecord } from '@/models/CrawlRecord'
import { dataDir } from '../config'
import type { ProcessedRecord } from '../process/processPage'

export interface FrontierInsert {
  url: string
  normalizedUrl: string
  /** Lowercase host (URL.host); defaults to the URL's host. */
  host?: string
  depth: number
  parentUrl?: string
}

/** Insert URLs if absent. Returns how many were actually new. */
export async function enqueueUrls(jobId: string, runNo: number, entries: FrontierInsert[]): Promise<number> {
  if (!entries.length) return 0
  const res = await CrawlFrontier.bulkWrite(
    entries.map(e => ({
      updateOne: {
        filter: { jobId, runNo, normalizedUrl: e.normalizedUrl },
        update: {
          $setOnInsert: {
            jobId, runNo, normalizedUrl: e.normalizedUrl, url: e.url, host: e.host ?? new URL(e.url).host.toLowerCase(), depth: e.depth, parentUrl: e.parentUrl,
            state: 'pending', attempts: 0, nextAttemptAt: new Date(0), createdAt: new Date(),
          },
        },
        upsert: true,
      },
    })),
    { ordered: false }
  )
  return res.upsertedCount
}

export async function frontierSize(jobId: string, runNo: number): Promise<number> {
  return CrawlFrontier.countDocuments({ jobId, runNo })
}

/** Claim the next due URL (BFS order). */
/** Record URLs that were found but must not be fetched (e.g. robots.txt), as skipped entries. Returns how many were new. */
export async function recordSkippedUrls(jobId: string, runNo: number, entries: FrontierInsert[], outcome: string, reason: string): Promise<number> {
  if (!entries.length) return 0
  const res = await CrawlFrontier.bulkWrite(
    entries.map(e => ({
      updateOne: {
        filter: { jobId, runNo, normalizedUrl: e.normalizedUrl },
        update: {
          $setOnInsert: {
            jobId, runNo, normalizedUrl: e.normalizedUrl, url: e.url, host: e.host ?? new URL(e.url).host.toLowerCase(), depth: e.depth,
            parentUrl: e.parentUrl, state: 'skipped', outcome, lastError: reason, attempts: 0, nextAttemptAt: new Date(0), createdAt: new Date(),
          },
        },
        upsert: true,
      },
    })),
    { ordered: false }
  )
  return res.upsertedCount
}

/** Skip every pending URL of a host (host excluded for this run). Returns how many were skipped. */
export async function skipHostPending(jobId: string, runNo: number, host: string, reason: string): Promise<number> {
  const res = await CrawlFrontier.updateMany(
    { jobId, runNo, host, state: 'pending' },
    { $set: { state: 'skipped', outcome: 'host_excluded', lastError: reason.slice(0, 500) } }
  )
  return res.modifiedCount
}

/** True when this run already has a successfully crawled page under this dedupe key. */
export async function pageCrawled(jobId: string, runNo: number, normalizedUrl: string): Promise<boolean> {
  return !!(await CrawlPage.exists({ jobId, runNo, normalizedUrl, outcome: { $in: ['ok', 'unchanged'] } }))
}

/**
 * A redirect from `via` already reached this URL: its own frontier entry (pending, or inserted
 * now as a placeholder) is marked as a duplicate so the page is not fetched twice.
 */
export async function markReachedViaRedirect(jobId: string, runNo: number, target: { url: string; normalizedUrl: string; depth: number }, via: string): Promise<void> {
  const lastError = `Already reached via redirect from ${via.slice(0, 400)}`
  await CrawlFrontier.updateOne(
    { jobId, runNo, normalizedUrl: target.normalizedUrl, state: 'pending' },
    { $set: { state: 'skipped', outcome: 'duplicate', lastError } }
  )
  await CrawlFrontier.updateOne(
    { jobId, runNo, normalizedUrl: target.normalizedUrl },
    {
      $setOnInsert: {
        jobId, runNo, normalizedUrl: target.normalizedUrl, url: target.url, host: new URL(target.url).host.toLowerCase(), depth: target.depth,
        state: 'skipped', outcome: 'duplicate', lastError, attempts: 0, nextAttemptAt: new Date(0), createdAt: new Date(),
      },
    },
    { upsert: true }
  )
}

export async function claimNext(jobId: string, runNo: number, inflightMs: number): Promise<ICrawlFrontier | null> {
  const now = new Date()
  return CrawlFrontier.findOneAndUpdate(
    { jobId, runNo, state: 'pending', nextAttemptAt: { $lte: now } },
    { $set: { state: 'inflight', inflightUntil: new Date(now.getTime() + inflightMs) }, $inc: { attempts: 1 } },
    { sort: { depth: 1, createdAt: 1 }, new: true }
  )
}

export async function nextDueAt(jobId: string, runNo: number): Promise<Date | null> {
  const e = await CrawlFrontier.findOne({ jobId, runNo, state: 'pending' }, { nextAttemptAt: 1 }).sort({ nextAttemptAt: 1 }).lean()
  return e?.nextAttemptAt ?? null
}

export async function setFrontierState(id: unknown, state: FrontierState, extra: { outcome?: string; lastError?: string; nextAttemptAt?: Date } = {}) {
  await CrawlFrontier.updateOne({ _id: id }, { $set: { state, ...extra }, $unset: { inflightUntil: '' } })
}

/** Put an entry back for a later attempt (does not consume an attempt for rate limits). */
export async function rescheduleFrontier(id: unknown, at: Date, lastError: string, refundAttempt: boolean) {
  await CrawlFrontier.updateOne(
    { _id: id },
    { $set: { state: 'pending', nextAttemptAt: at, lastError }, $unset: { inflightUntil: '' }, ...(refundAttempt ? { $inc: { attempts: -1 } } : {}) }
  )
}

export interface PageMeta {
  jobId: string
  runNo: number
  normalizedUrl: string
  url: string
  finalUrl?: string
  depth: number
  httpStatus?: number
  contentType?: string
  kind?: 'html' | 'json'
  elapsedMs?: number
  title?: string
  contentHash?: string
  structureSignature?: string
  structureChanged?: boolean
  version?: number
  outcome: PageOutcome
  attempts: number
  error?: string
}

/** Steps 1–2: raw payload + page metadata in state 'fetched'. */
export async function savePageFetched(meta: PageMeta, rawPayload: Record<string, unknown> | null): Promise<void> {
  const fetchedAt = new Date()
  if (rawPayload) {
    await CrawlRawPage.updateOne(
      { jobId: meta.jobId, runNo: meta.runNo, normalizedUrl: meta.normalizedUrl },
      { $set: { payload: rawPayload, fetchedAt } },
      { upsert: true }
    )
  }
  await CrawlPage.updateOne(
    { jobId: meta.jobId, runNo: meta.runNo, normalizedUrl: meta.normalizedUrl },
    { $set: { ...meta, fetchedAt, state: 'fetched', recordCount: 0 } },
    { upsert: true }
  )
}

/** Step 3: records upsert. Returns { inserted, duplicates } (idempotent replays count as neither). */
export async function saveRecords(
  jobId: string,
  runNo: number,
  page: { url: string; normalizedUrl: string },
  records: ProcessedRecord[],
  seqBase: number,
  unchanged = false
): Promise<{ inserted: number; duplicates: number }> {
  if (!records.length) return { inserted: 0, duplicates: 0 }
  const fetchedAt = new Date()
  let inserted = 0
  let duplicates = 0
  // Chunk to keep bulk payloads bounded.
  for (let i = 0; i < records.length; i += 500) {
    const chunk = records.slice(i, i + 500)
    const res = await CrawlRecord.bulkWrite(
      chunk.map((r, j) => ({
        updateOne: {
          filter: { jobId, runNo, type: r.type, recordHash: r.recordHash },
          update: {
            $setOnInsert: {
              jobId, runNo, type: r.type, recordHash: r.recordHash, data: r.data, valid: r.valid, issues: r.issues,
              sourceUrl: page.url, fetchedAt, piiMasked: r.piiMasked, piiFound: r.piiFound, missing: r.missing,
              filled: r.filled, expected: r.expected, unchanged, seq: seqBase + i + j,
              expiresAt: new Date(Date.now() + 90 * 86_400_000),
            },
            $addToSet: { seenOn: page.normalizedUrl },
          },
          upsert: true,
        },
      })),
      { ordered: false }
    )
    inserted += res.upsertedCount
    duplicates += res.modifiedCount // matched an existing record from another page
  }
  return { inserted, duplicates }
}

/** Step 4: commit marker. Only called after saveRecords succeeded. */
export async function markPageProcessed(jobId: string, runNo: number, normalizedUrl: string, recordCount: number, anomaly: boolean) {
  await CrawlPage.updateOne({ jobId, runNo, normalizedUrl }, { $set: { state: 'processed', recordCount, anomaly } })
}

export async function countPageRecords(jobId: string, runNo: number, normalizedUrl: string): Promise<number> {
  return CrawlRecord.countDocuments({ jobId, runNo, seenOn: normalizedUrl })
}

/**
 * Recovery integrity check, run before a worker resumes a job:
 * - inflight frontier entries → pending (their worker died)
 * - pages stuck in 'fetched' → their frontier entry back to pending
 * - 'processed' pages whose stored record count doesn't match → back to pending
 */
export async function recoverIntegrity(jobId: string, runNo: number): Promise<{ requeued: number }> {
  let requeued = 0
  const inflight = await CrawlFrontier.updateMany(
    { jobId, runNo, state: 'inflight' },
    { $set: { state: 'pending', nextAttemptAt: new Date() }, $unset: { inflightUntil: '' } }
  )
  requeued += inflight.modifiedCount

  const pages = await CrawlPage.find({ jobId, runNo, outcome: { $in: ['ok', 'unchanged'] } }, { normalizedUrl: 1, state: 1, recordCount: 1 }).lean()
  for (const p of pages) {
    let broken = p.state !== 'processed'
    if (!broken) {
      const actual = await countPageRecords(jobId, runNo, p.normalizedUrl)
      // Records shared with other pages are counted once per page via seenOn, so equality must hold.
      broken = actual < p.recordCount
    }
    if (broken) {
      const res = await CrawlFrontier.updateOne(
        { jobId, runNo, normalizedUrl: p.normalizedUrl, state: { $ne: 'pending' } },
        { $set: { state: 'pending', nextAttemptAt: new Date() }, $inc: { attempts: -1 } }
      )
      await CrawlPage.updateOne({ jobId, runNo, normalizedUrl: p.normalizedUrl }, { $set: { state: 'fetched' } })
      requeued += res.modifiedCount
    }
  }
  return { requeued }
}

/** Pages of the previous run (for incremental re-crawls). */
export async function previousRunPages(jobId: string, runNo: number): Promise<Map<string, { contentHash?: string; structureSignature?: string; version: number }>> {
  const map = new Map<string, { contentHash?: string; structureSignature?: string; version: number }>()
  if (runNo <= 1) return map
  const docs = await CrawlPage.find({ jobId, runNo: runNo - 1, state: 'processed' }, { normalizedUrl: 1, contentHash: 1, structureSignature: 1, version: 1 }).lean()
  for (const d of docs) map.set(d.normalizedUrl, { contentHash: d.contentHash, structureSignature: d.structureSignature, version: d.version ?? 1 })
  return map
}

/** Re-use the previous run's records for an unchanged page (no re-processing). */
export async function copyUnchangedRecords(jobId: string, runNo: number, page: { url: string; normalizedUrl: string }, seqBase: number) {
  const prev = await CrawlRecord.find({ jobId, runNo: runNo - 1, seenOn: page.normalizedUrl }).lean()
  const records: ProcessedRecord[] = prev.map(r => ({
    type: r.type, data: r.data, valid: r.valid, issues: r.issues, recordHash: r.recordHash, piiFound: r.piiFound as ProcessedRecord['piiFound'],
    piiMasked: r.piiMasked, missing: r.missing ?? [], filled: r.filled ?? 0, expected: r.expected ?? 0,
  }))
  const res = await saveRecords(jobId, runNo, page, records, seqBase, true)
  return { ...res, total: records.length }
}

/** Remove every trace of a job: data, logs, exports (files too). Audited without data. */
export async function cascadeDeleteJob(jobId: string, deletedBy: string): Promise<Record<string, number>> {
  const job = await CrawlJob.findById(jobId).lean()
  if (!job) return {}
  const exports = await CrawlExport.find({ jobId }, { filePath: 1 }).lean()
  let files = 0
  for (const e of exports) {
    if (e.filePath && isInsideDataDir(e.filePath)) {
      await fs.rm(e.filePath, { force: true }).catch(() => undefined)
      files++
    }
  }
  const removed: Record<string, number> = {
    frontier: (await CrawlFrontier.deleteMany({ jobId })).deletedCount,
    pages: (await CrawlPage.deleteMany({ jobId })).deletedCount,
    rawPages: (await CrawlRawPage.deleteMany({ jobId })).deletedCount,
    records: (await CrawlRecord.deleteMany({ jobId })).deletedCount,
    logs: (await CrawlLog.deleteMany({ jobId })).deletedCount,
    exports: (await CrawlExport.deleteMany({ jobId })).deletedCount,
    exportFiles: files,
  }
  await CrawlJob.deleteOne({ _id: jobId })
  await CrawlDeletion.create({ jobId, ownerId: job.ownerId, origin: job.origin, deletedBy, at: new Date(), removed })
  return removed
}

export function isInsideDataDir(p: string): boolean {
  const root = path.resolve(dataDir())
  const target = path.resolve(p)
  return target === root || target.startsWith(root + path.sep)
}
