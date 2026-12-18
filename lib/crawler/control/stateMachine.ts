// Server only. Atomic, validated job state transitions with an audit trail.
import type { UpdateQuery } from 'mongoose'
import { CrawlJob, type ICrawlJob } from '@/models/CrawlJob'
import type { JobStatus } from '@/types/crawl'
import { canTransition } from './stateRules'

export class TransitionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'TransitionError'
  }
}

export interface TransitionOptions {
  actor: string
  reason: string
  /** Extra fields to $set in the same atomic update. */
  set?: Record<string, unknown>
  inc?: Record<string, number>
  unset?: string[]
  /** Require this exact stateVersion (optimistic concurrency). */
  expectVersion?: number
  /** Require the caller to hold this lease token (worker writes). */
  fenceToken?: number
}

/**
 * Move a job from one of `from` to `to` in a single findOneAndUpdate.
 * Returns the updated job, or null if the job was not in an allowed state (someone else won).
 */
export async function transition(
  jobId: string,
  from: JobStatus[],
  to: JobStatus,
  opts: TransitionOptions
): Promise<ICrawlJob | null> {
  const legal = from.filter(f => canTransition(f, to))
  if (legal.length === 0) throw new TransitionError(`Illegal transition ${from.join('|')} → ${to}`)

  const filter: Record<string, unknown> = { _id: jobId, status: { $in: legal } }
  if (opts.expectVersion !== undefined) filter.stateVersion = opts.expectVersion
  if (opts.fenceToken !== undefined) filter['lease.token'] = opts.fenceToken

  const current = await CrawlJob.findOne(filter, { status: 1 }).lean()
  if (!current) return null

  const update: UpdateQuery<ICrawlJob> = {
    $set: { status: to, ...(opts.set ?? {}) },
    $inc: { stateVersion: 1, ...(opts.inc ?? {}) },
    $push: {
      auditTrail: {
        $each: [{ at: new Date(), actor: opts.actor, from: current.status, to, reason: opts.reason }],
        $slice: -500,
      },
    },
  }
  if (opts.unset?.length) update.$unset = Object.fromEntries(opts.unset.map(k => [k, '']))

  // Filter on the status we just read too, so the audit "from" is exact and the update is atomic.
  return CrawlJob.findOneAndUpdate({ ...filter, status: current.status }, update, { new: true })
}

/** Append an audit entry without changing status (e.g. lease takeover, robots change). */
export async function audit(jobId: string, actor: string, reason: string): Promise<void> {
  const job = await CrawlJob.findById(jobId, { status: 1 }).lean()
  if (!job) return
  await CrawlJob.updateOne(
    { _id: jobId },
    { $push: { auditTrail: { $each: [{ at: new Date(), actor, from: job.status, to: job.status, reason }], $slice: -500 } } }
  )
}
