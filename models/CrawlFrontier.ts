import mongoose, { Schema, Document, Model } from 'mongoose'

export type FrontierState = 'pending' | 'inflight' | 'done' | 'failed' | 'skipped'

export interface ICrawlFrontier extends Document {
  jobId: string
  runNo: number
  normalizedUrl: string
  url: string
  /** Lowercase host (with port if any); used to skip a whole host. */
  host?: string
  depth: number
  parentUrl?: string
  state: FrontierState
  attempts: number
  nextAttemptAt: Date
  inflightUntil?: Date
  lastError?: string
  outcome?: string
  createdAt: Date
}

const CrawlFrontierSchema = new Schema<ICrawlFrontier>(
  {
    jobId:         { type: String, required: true },
    runNo:         { type: Number, required: true },
    normalizedUrl: { type: String, required: true },
    url:           { type: String, required: true },
    host:          { type: String },
    depth:         { type: Number, required: true },
    parentUrl:     { type: String },
    state:         { type: String, required: true, enum: ['pending', 'inflight', 'done', 'failed', 'skipped'] },
    attempts:      { type: Number, required: true, default: 0 },
    nextAttemptAt: { type: Date, required: true, default: () => new Date(0) },
    inflightUntil: { type: Date },
    lastError:     { type: String },
    outcome:       { type: String },
  },
  { collection: 'crawl_frontier', timestamps: { createdAt: true, updatedAt: false } }
)

// One entry per URL per run → enqueueing is idempotent.
CrawlFrontierSchema.index({ jobId: 1, runNo: 1, normalizedUrl: 1 }, { unique: true })
CrawlFrontierSchema.index({ jobId: 1, runNo: 1, state: 1, nextAttemptAt: 1, depth: 1 })
CrawlFrontierSchema.index({ jobId: 1, runNo: 1, host: 1, state: 1 })

export const CrawlFrontier: Model<ICrawlFrontier> =
  mongoose.models.CrawlFrontier || mongoose.model<ICrawlFrontier>('CrawlFrontier', CrawlFrontierSchema)
