import mongoose, { Schema, Document, Model } from 'mongoose'

/** Audit entry for a deleted crawl job. Contains no crawled data. */
export interface ICrawlDeletion extends Document {
  jobId: string
  ownerId: string
  origin: string
  deletedBy: string
  at: Date
  removed: Record<string, number>
}

const CrawlDeletionSchema = new Schema<ICrawlDeletion>(
  {
    jobId:     { type: String, required: true },
    ownerId:   { type: String, required: true },
    origin:    { type: String, required: true },
    deletedBy: { type: String, required: true },
    at:        { type: Date, required: true },
    removed:   { type: Schema.Types.Mixed, default: {} },
  },
  { collection: 'crawl_deletions', timestamps: false }
)

export const CrawlDeletion: Model<ICrawlDeletion> =
  mongoose.models.CrawlDeletion || mongoose.model<ICrawlDeletion>('CrawlDeletion', CrawlDeletionSchema)
