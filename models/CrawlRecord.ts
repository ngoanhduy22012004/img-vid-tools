import mongoose, { Schema, Document, Model } from 'mongoose'
import { RETENTION } from '@/lib/crawler/config'
import type { RecordType } from '@/types/crawl'

/** One processed (cleaned, validated, PII-masked) record. */
export interface ICrawlRecord extends Document {
  jobId: string
  runNo: number
  type: RecordType
  recordHash: string
  data: Record<string, unknown>
  valid: boolean
  issues: string[]
  sourceUrl: string
  fetchedAt: Date
  /** Every page this exact record was seen on; length > 1 means duplicates were merged. */
  seenOn: string[]
  piiMasked: boolean
  piiFound: string[]
  /** Expected fields that were empty, plus filled/expected counts (for completeness). */
  missing: string[]
  filled: number
  expected: number
  unchanged: boolean
  seq: number
  expiresAt: Date
}

const CrawlRecordSchema = new Schema<ICrawlRecord>(
  {
    jobId:      { type: String, required: true },
    runNo:      { type: Number, required: true },
    type:       { type: String, required: true, enum: ['table', 'text', 'link', 'image', 'json'] },
    recordHash: { type: String, required: true },
    data:       { type: Schema.Types.Mixed, required: true },
    valid:      { type: Boolean, required: true },
    issues:     { type: [String], default: [] },
    sourceUrl:  { type: String, required: true },
    fetchedAt:  { type: Date, required: true },
    seenOn:     { type: [String], default: [] },
    piiMasked:  { type: Boolean, default: false },
    piiFound:   { type: [String], default: [] },
    missing:    { type: [String], default: [] },
    filled:     { type: Number, default: 0 },
    expected:   { type: Number, default: 0 },
    unchanged:  { type: Boolean, default: false },
    seq:        { type: Number, required: true },
    expiresAt:  { type: Date, required: true, default: () => new Date(Date.now() + RETENTION.recordsDays * 86_400_000) },
  },
  { collection: 'crawl_records', timestamps: false, minimize: false }
)

CrawlRecordSchema.index({ jobId: 1, runNo: 1, type: 1, recordHash: 1 }, { unique: true })
CrawlRecordSchema.index({ jobId: 1, runNo: 1, type: 1, valid: 1, seq: 1 })
CrawlRecordSchema.index({ jobId: 1, runNo: 1, sourceUrl: 1 })
CrawlRecordSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export const CrawlRecord: Model<ICrawlRecord> =
  mongoose.models.CrawlRecord || mongoose.model<ICrawlRecord>('CrawlRecord', CrawlRecordSchema)
