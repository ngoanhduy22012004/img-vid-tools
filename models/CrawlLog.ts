import mongoose, { Schema, Document, Model } from 'mongoose'
import { RETENTION } from '@/lib/crawler/config'

export type LogLevel = 'info' | 'warn' | 'error'

export interface ICrawlLog extends Document {
  jobId: string
  runNo: number
  at: Date
  level: LogLevel
  event: string
  url?: string
  message: string
  data?: Record<string, unknown>
  expiresAt: Date
}

const CrawlLogSchema = new Schema<ICrawlLog>(
  {
    jobId:   { type: String, required: true },
    runNo:   { type: Number, required: true },
    at:      { type: Date, required: true },
    level:   { type: String, required: true, enum: ['info', 'warn', 'error'] },
    event:   { type: String, required: true },
    url:     { type: String },
    message: { type: String, required: true },
    data:    { type: Schema.Types.Mixed },
    expiresAt: { type: Date, required: true, default: () => new Date(Date.now() + RETENTION.logsDays * 86_400_000) },
  },
  { collection: 'crawl_logs', timestamps: false }
)

CrawlLogSchema.index({ jobId: 1, at: -1 })
CrawlLogSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const CrawlLog: Model<ICrawlLog> =
  mongoose.models.CrawlLog || mongoose.model<ICrawlLog>('CrawlLog', CrawlLogSchema)
