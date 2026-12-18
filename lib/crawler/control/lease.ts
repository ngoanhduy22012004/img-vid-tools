// Server only. Job lease with expiry, heartbeat renewal and a fencing token.
// Only the holder of the current token may write job state; a worker that loses its
// lease (missed heartbeats) gets every subsequent fenced write rejected.
import { CrawlJob } from '@/models/CrawlJob'
import { LEASE } from '../config'

export interface Lease {
  jobId: string
  workerId: string
  token: number
}

export class LeaseLostError extends Error {
  constructor() {
    super('Job lease lost — another worker owns this job')
    this.name = 'LeaseLostError'
  }
}

/** Atomically take the lease if it is free or expired. Returns null if someone else holds it. */
export async function acquireLease(jobId: string, workerId: string, runNo: number): Promise<Lease | null> {
  const now = new Date()
  const doc = await CrawlJob.findOneAndUpdate(
    {
      _id: jobId,
      runNo,
      status: { $in: ['queued', 'running', 'pausing', 'interrupted'] },
      $or: [{ lease: null }, { 'lease.expiresAt': { $lt: now } }],
    },
    [
      {
        $set: {
          fencingSeq: { $add: ['$fencingSeq', 1] },
          lease: {
            workerId,
            token: { $add: ['$fencingSeq', 1] },
            expiresAt: new Date(now.getTime() + LEASE.durationMs),
          },
        },
      },
    ],
    { new: true }
  ).lean()
  if (!doc?.lease) return null
  return { jobId, workerId, token: doc.lease.token }
}

/** Extend the lease. Returns false when the lease was lost. */
export async function renewLease(lease: Lease): Promise<boolean> {
  const res = await CrawlJob.updateOne(
    { _id: lease.jobId, 'lease.token': lease.token, 'lease.workerId': lease.workerId },
    { $set: { 'lease.expiresAt': new Date(Date.now() + LEASE.durationMs) } }
  )
  return res.matchedCount === 1
}

export async function releaseLease(lease: Lease): Promise<void> {
  await CrawlJob.updateOne({ _id: lease.jobId, 'lease.token': lease.token }, { $set: { lease: null } })
}

/** Filter fragment that makes a job write conditional on holding the lease. */
export function fenced(lease: Lease): Record<string, unknown> {
  return { _id: lease.jobId, 'lease.token': lease.token }
}

/** Runs a heartbeat until stopped; calls onLost once if the lease cannot be renewed. */
export function startHeartbeat(lease: Lease, onLost: () => void): () => void {
  let stopped = false
  const timer = setInterval(async () => {
    if (stopped) return
    try {
      const ok = await renewLease(lease)
      if (!ok && !stopped) {
        stopped = true
        clearInterval(timer)
        onLost()
      }
    } catch (err) {
      console.error('[crawl:lease] heartbeat failed', (err as Error).message)
    }
  }, LEASE.heartbeatMs)
  return () => {
    stopped = true
    clearInterval(timer)
  }
}
