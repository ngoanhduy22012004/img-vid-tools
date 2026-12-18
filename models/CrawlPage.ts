import mongoose, { Schema, Document, Model } from 'mongoose'
import { RETENTION } from '@/lib/crawler/config'

export type PageOutcome = 'ok' | 'unchanged' | 'restricted' | 'failed' | 'skipped' | 'out_of_scope'

/** Page metadata (kept as long as processed records). The raw payload lives in CrawlRawPage. */
export interface ICrawlPage extends Document {
  jobId: string
  runNo: number
  normalizedUrl: string
  url: string
  finalUrl?: string
  depth: number
  httpStatus?: number
  contentType?: string
  kind?: 'html' | 'json'
  fetchedAt: Date
  elapsedMs?: number
  title?: string
  contentHash?: string
  structureSignature?: string
  structureChanged: boolean
  anomaly: boolean
  version: number
  state: 'fetched' | 'processed'
  outcome: PageOutcome
  recordCount: number
  attempts: number
  error?: string
  expiresAt: Date
}

const CrawlPageSchema = new Schema<ICrawlPage>(
  {
    jobId:         { type: String, required: true },
    runNo:         { type: Number, required: true },
    normalizedUrl: { type: String, required: true },
    url:           { type: String, required: true },
    finalUrl:      { type: String },
    depth:         { type: Number, required: true },
    httpStatus:    { type: Number },
    contentType:   { type: String },
    kind:          { type: String, enum: ['html', 'json'] },
    fetchedAt:     { type: Date, required: true },
    elapsedMs:     { type: Number },
    title:         { type: String },
    contentHash:   { type: String },
    structureSignature: { type: String },
    structureChanged:   { type: Boolean, default: false },
    anomaly:       { type: Boolean, default: false },
    version:       { type: Number, default: 1 },
    state:         { type: String, required: true, enum: ['fetched', 'processed'] },
    outcome:       { type: String, required: true },
    recordCount:   { type: Number, default: 0 },
    attempts:      { type: Number, default: 1 },
    error:         { type: String },
    expiresAt:     { type: Date, required: true, default: () => new Date(Date.now() + RETENTION.recordsDays * 86_400_000) },
  },
  { collection: 'crawl_pages', timestamps: false }
)

CrawlPageSchema.index({ jobId: 1, runNo: 1, normalizedUrl: 1 }, { unique: true })
CrawlPageSchema.index({ jobId: 1, runNo: 1, fetchedAt: -1 })
CrawlPageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const CrawlPage: Model<ICrawlPage> =
  mongoose.models.CrawlPage || mongoose.model<ICrawlPage>('CrawlPage', CrawlPageSchema)
