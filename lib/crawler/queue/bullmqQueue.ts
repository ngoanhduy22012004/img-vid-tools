// Server only. BullMQ (Redis) implementation of JobQueue — durable across restarts.
// BullMQ guarantees one active worker per queue entry via its own lock (auto-renewed,
// stalled entries re-delivered); the Mongo job lease adds fencing on top of that.
import { Queue, Worker, type Job } from 'bullmq'
import { createBullConnection } from '@/lib/redis'
import { LEASE, WORKER } from '../config'
import type { CrawlTask, ExportTask, JobQueue, MaintenanceTask, WorkerHandlers } from './JobQueue'

const PREFIX = 'crawlq'
const Q_CRAWL = 'crawl'
const Q_EXPORT = 'export'
const Q_MAINT = 'maintenance'

declare global {
  var _crawlQueue: BullJobQueue | undefined
}

class BullJobQueue implements JobQueue {
  private crawlQ = new Queue<CrawlTask>(Q_CRAWL, { connection: createBullConnection(), prefix: PREFIX })
  private exportQ = new Queue<ExportTask>(Q_EXPORT, { connection: createBullConnection(), prefix: PREFIX })
  private maintQ = new Queue<MaintenanceTask>(Q_MAINT, { connection: createBullConnection(), prefix: PREFIX })
  private workers: Worker[] = []

  async enqueueCrawl(task: CrawlTask, dedupeKey: string): Promise<string> {
    // BullMQ ignores add() when an entry with the same jobId exists → duplicate enqueue is a no-op.
    const id = `crawl-${task.jobId}-${dedupeKey}`.replace(/[^A-Za-z0-9_-]/g, '_')
    await this.crawlQ.add('run', task, {
      jobId: id,
      attempts: 1,
      removeOnComplete: { age: 24 * 3600, count: 1000 },
      removeOnFail: { age: 7 * 24 * 3600, count: 1000 },
    })
    return id
  }

  async enqueueExport(task: ExportTask): Promise<string> {
    const id = `export-${task.exportId}`
    await this.exportQ.add('export', task, {
      jobId: id,
      attempts: 2,
      backoff: { type: 'exponential', delay: 10_000 },
      removeOnComplete: { age: 24 * 3600 },
      removeOnFail: { age: 7 * 24 * 3600 },
    })
    return id
  }

  async isQueued(queueJobId: string): Promise<boolean> {
    const job = await this.crawlQ.getJob(queueJobId)
    if (!job) return false
    const state = await job.getState()
    return state === 'waiting' || state === 'active' || state === 'delayed' || state === 'prioritized' || state === 'waiting-children'
  }

  async removeCrawlEntries(jobId: string): Promise<void> {
    const jobs = await this.crawlQ.getJobs(['waiting', 'delayed', 'prioritized', 'completed', 'failed'], 0, 2000)
    await Promise.all(jobs.filter(j => j?.data?.jobId === jobId).map(j => j.remove().catch(() => undefined)))
  }

  async startWorkers(handlers: WorkerHandlers): Promise<void> {
    const common = { prefix: PREFIX, lockDuration: LEASE.durationMs, stalledInterval: LEASE.durationMs, maxStalledCount: 3 }
    this.workers.push(
      new Worker<CrawlTask>(Q_CRAWL, async (job: Job<CrawlTask>) => handlers.crawl(job.data), {
        ...common, connection: createBullConnection(), concurrency: WORKER.crawlConcurrency,
      }),
      new Worker<ExportTask>(Q_EXPORT, async (job: Job<ExportTask>) => handlers.export(job.data), {
        ...common, connection: createBullConnection(), concurrency: WORKER.exportConcurrency,
      }),
      new Worker<MaintenanceTask>(Q_MAINT, async (job: Job<MaintenanceTask>) => handlers.maintenance(job.data), {
        ...common, connection: createBullConnection(), concurrency: 1,
      })
    )
    for (const w of this.workers) {
      w.on('failed', (job, err) => console.error(`[crawl:queue] ${w.name} ${job?.id} failed: ${err.message}`))
      w.on('error', err => console.error(`[crawl:queue] ${w.name} error: ${err.message}`))
    }
    await this.maintQ.upsertJobScheduler('sweep', { every: WORKER.sweepEveryMs }, { name: 'sweep', data: { kind: 'sweep' } })
    await this.maintQ.upsertJobScheduler('retention', { every: WORKER.retentionEveryMs }, { name: 'retention', data: { kind: 'retention' } })
    // Run a sweep right away so jobs interrupted by the last shutdown recover promptly.
    await this.maintQ.add('sweep-now', { kind: 'sweep' }, { removeOnComplete: true, removeOnFail: 100 })
  }

  async close(): Promise<void> {
    await Promise.all(this.workers.map(w => w.close()))
    await Promise.all([this.crawlQ.close(), this.exportQ.close(), this.maintQ.close()])
  }
}

export function getQueue(): JobQueue {
  if (!global._crawlQueue) global._crawlQueue = new BullJobQueue()
  return global._crawlQueue
}
