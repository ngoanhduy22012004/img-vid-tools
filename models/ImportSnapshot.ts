import mongoose, { Schema, Document, Model } from 'mongoose'
import type { Operation } from '@/types/import'

export interface IImportSnapshot extends Document {
  importId: string
  entity: string
  entityId: string
  operation: Operation
  payload: Record<string, unknown>[]
  createdIds?: string[]
  createdAt: Date
}

const ImportSnapshotSchema = new Schema<IImportSnapshot>(
  {
    importId:  { type: String, required: true, index: true },
    entity:    { type: String, required: true },
    entityId:  { type: String, required: true },
    operation: { type: String, required: true, enum: ['create', 'update', 'upsert', 'delete'] },
    payload:   { type: Schema.Types.Mixed, required: true },
    createdIds: { type: [String], default: [] },
    createdAt: { type: Date, default: Date.now },
  },
  { collection: 'import_snapshots', timestamps: false }
)

export const ImportSnapshot: Model<IImportSnapshot> =
  mongoose.models.ImportSnapshot ||
  mongoose.model<IImportSnapshot>('ImportSnapshot', ImportSnapshotSchema)
