import mongoose, { Schema, Document, Model } from 'mongoose'
import type { ExportStatus, SheetKey } from '@/types/crawl'

export interface ICrawlExport extends Document {
  jobId: string
  runNo: number
  ownerId: string
  createdBy: string
  status: ExportStatus
  sheets: SheetKey[]
  includeSensitive: boolean
  fileName: string
  filePath?: string
  sizeBytes?: number
  sha256?: string
  rowCounts?: Record<string, number>
  error?: string
  idempotencyKey?: string
  createdAt: Date
  /** File is deleted by the maintenance job after this time. */
  expiresAt: Date
  /** Document itself is removed by TTL a day after the file. */
  purgeAt: Date
}

const CrawlExportSchema = new Schema<ICrawlExport>(
  {
    jobId:     { type: String, required: true, index: true },
    runNo:     { type: Number, required: true },
    ownerId:   { type: String, required: true },
    createdBy: { type: String, required: true },
    status:    { type: String, required: true, enum: ['queued', 'running', 'validating', 'ready', 'failed', 'expired'] },
    sheets:    { type: [String], required: true },
    includeSensitive: { type: Boolean, default: false },
    fileName:  { type: String, required: true },
    filePath:  { type: String },
    sizeBytes: { type: Number },
    sha256:    { type: String },
    rowCounts: { type: Schema.Types.Mixed },
    error:     { type: String },
    idempotencyKey: { type: String },
    createdAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    purgeAt:   { type: Date, required: true },
  },
  { collection: 'crawl_exports', timestamps: false }
)

CrawlExportSchema.index({ jobId: 1, idempotencyKey: 1 }, { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } })
CrawlExportSchema.index({ status: 1, expiresAt: 1 })
CrawlExportSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 })

export const CrawlExport: Model<ICrawlExport> =
  mongoose.models.CrawlExport || mongoose.model<ICrawlExport>('CrawlExport', CrawlExportSchema)
