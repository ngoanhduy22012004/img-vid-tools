import mongoose, { Schema, Document, Model } from 'mongoose'
import { RETENTION } from '@/lib/crawler/config'

/**
 * Raw extraction result for one page, exactly as extracted (before cleaning/masking).
 * Short retention, admin-only access. Never contains cookies, auth headers or tokens.
 */
export interface ICrawlRawPage extends Document {
  jobId: string
  runNo: number
  normalizedUrl: string
  fetchedAt: Date
  payload: Record<string, unknown>
  expiresAt: Date
}

const CrawlRawPageSchema = new Schema<ICrawlRawPage>(
  {
    jobId:         { type: String, required: true },
    runNo:         { type: Number, required: true },
    normalizedUrl: { type: String, required: true },
    fetchedAt:     { type: Date, required: true },
    payload:       { type: Schema.Types.Mixed, required: true },
    expiresAt:     { type: Date, required: true, default: () => new Date(Date.now() + RETENTION.rawPagesDays * 86_400_000) },
  },
  { collection: 'crawl_raw_pages', timestamps: false, minimize: false }
)

CrawlRawPageSchema.index({ jobId: 1, runNo: 1, normalizedUrl: 1 }, { unique: true })
CrawlRawPageSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const CrawlRawPage: Model<ICrawlRawPage> =
  mongoose.models.CrawlRawPage || mongoose.model<ICrawlRawPage>('CrawlRawPage', CrawlRawPageSchema)
