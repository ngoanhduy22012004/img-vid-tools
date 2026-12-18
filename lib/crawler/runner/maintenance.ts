// Server only. Periodic maintenance: stale-lease recovery and retention cleanup.
import fsp from 'node:fs/promises'
import path from 'node:path'
import { connectDB } from '@/lib/mongo'
import { CrawlExport } from '@/models/CrawlExport'
import { CrawlFrontier } from '@/models/CrawlFrontier'
import { CrawlJob } from '@/models/CrawlJob'
import { RETENTION } from '../config'
import { transition } from '../control/stateMachine'
import { getQueue } from '../queue/bullmqQueue'
import { isInsideDataDir } from '../storage/repo'
import { exportsDir } from './exportRunner'
import type { MaintenanceTask } from '../queue/JobQueue'

const MAX_AUTO_RECOVERIES = 3

export async function runMaintenance(task: MaintenanceTask): Promise<void> {
  await connectDB()
  if (task.kind === 'sweep') await sweepStaleJobs()
  else await retentionCleanup()
}

/** Re-queue jobs whose worker vanished (lease expired), and queued jobs missing from the queue. */
export async function sweepStaleJobs(): Promise<void> {
  const now = new Date()
  const stale = await CrawlJob.find({
    status: { $in: ['running', 'pausing'] },
    $or: [{ lease: null }, { 'lease.expiresAt': { $lt: now } }],
  }).lean()

  for (const job of stale) {
    const jobId = String(job._id)
    if (job.status === 'pausing') {
      // The user asked to pause; honour that instead of auto-resuming.
      await transition(jobId, ['pausing'], 'paused', {
        actor: 'system:sweeper', reason: 'Paused (worker stopped responding while pausing)', expectVersion: job.stateVersion,
        set: { lease: null, controlRequest: null },
      })
      continue
    }
    const interrupted = await transition(jobId, ['running'], 'interrupted', {
      actor: 'system:sweeper', reason: 'Worker stopped responding (lease expired)', expectVersion: job.stateVersion,
      set: { lease: null },
    })
    if (!interrupted) continue
    if (job.controlRequest === 'stop') {
      await transition(jobId, ['interrupted'], 'stopped', { actor: 'system:sweeper', reason: 'Stopped by user', set: { completedAt: new Date(), controlRequest: null } })
      continue
    }
    if ((job.autoRecoveries ?? 0) >= MAX_AUTO_RECOVERIES) {
      console.warn(`[crawl:sweeper] job ${jobId} interrupted ${job.autoRecoveries} times — leaving for an operator`)
      continue
    }
    const queued = await transition(jobId, ['interrupted'], 'queued', {
      actor: 'system:sweeper', reason: 'Automatic recovery from the last checkpoint', inc: { autoRecoveries: 1 },
    })
    if (queued) {
      const qid = await getQueue().enqueueCrawl({ jobId, runNo: queued.runNo }, `r${queued.runNo}-v${queued.stateVersion}`)
      await CrawlJob.updateOne({ _id: jobId }, { $set: { queueJobId: qid } })
      console.log(`[crawl:sweeper] re-queued interrupted job ${jobId}`)
    }
  }

  // Queued jobs whose queue entry disappeared (e.g. Redis was flushed) are enqueued again.
  const cutoff = new Date(Date.now() - 2 * 60_000)
  const queued = await CrawlJob.find({ status: 'queued', updatedAt: { $lt: cutoff } }).lean()
  for (const job of queued) {
    if (job.queueJobId && (await getQueue().isQueued(job.queueJobId))) continue
    const qid = await getQueue().enqueueCrawl({ jobId: String(job._id), runNo: job.runNo }, `r${job.runNo}-v${job.stateVersion}-s${Date.now()}`)
    await CrawlJob.updateOne({ _id: job._id, status: 'queued' }, { $set: { queueJobId: qid } })
    console.log(`[crawl:sweeper] re-enqueued orphaned queued job ${String(job._id)}`)
  }
}

/** Delete expired export files; drop frontier data of long-finished jobs. TTL indexes handle the rest. */
export async function retentionCleanup(): Promise<void> {
  const now = new Date()
  const expired = await CrawlExport.find({ status: { $ne: 'expired' }, expiresAt: { $lt: now } }).lean()
  for (const e of expired) {
    if (e.filePath && isInsideDataDir(e.filePath)) await fsp.rm(e.filePath, { force: true }).catch(() => undefined)
    await CrawlExport.updateOne({ _id: e._id }, { $set: { status: 'expired' }, $unset: { filePath: '' } })
  }

  // Orphan files (no export document) in the exports directory.
  const known = new Set((await CrawlExport.find({ filePath: { $exists: true } }, { filePath: 1 }).lean()).map(e => path.resolve(e.filePath!)))
  const dir = exportsDir()
  const files = await fsp.readdir(dir).catch(() => [] as string[])
  for (const f of files) {
    const full = path.resolve(dir, f)
    if (!known.has(full)) await fsp.rm(full, { force: true }).catch(() => undefined)
  }

  const oldJobs = await CrawlJob.find(
    { status: { $in: ['completed', 'stopped', 'failed'] }, completedAt: { $lt: new Date(Date.now() - RETENTION.recordsDays * 86_400_000) } },
    { _id: 1 }
  ).lean()
  if (oldJobs.length) await CrawlFrontier.deleteMany({ jobId: { $in: oldJobs.map(j => String(j._id)) } })
}
