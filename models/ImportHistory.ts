import mongoose, { Schema, Document, Model } from 'mongoose'
import type { Operation, RunStatus, ChunkError } from '@/types/import'

// Omit 'errors' because Mongoose Document reserves that for ValidationError.
export interface IImportHistory extends Omit<Document, 'errors'> {
  entity: string
  entityId: string
  operation: Operation
  totalRows: number
  successRows: number
  failedRows: number
  status: RunStatus
  startedAt: Date
  completedAt: Date
  errors: ChunkError[]
  snapshotId?: string
}

const ChunkErrorSchema = new Schema<ChunkError>(
  {
    chunkIndex: { type: Number, required: true },
    message:    { type: String, required: true },
    status:     { type: Number },
  },
  { _id: false }
)

const ImportHistorySchema = new Schema<IImportHistory>(
  {
    entity:      { type: String, required: true, index: true },
    entityId:    { type: String, required: true, index: true },
    operation:   { type: String, required: true, enum: ['create', 'update', 'upsert', 'delete'] },
    totalRows:   { type: Number, required: true },
    successRows: { type: Number, required: true },
    failedRows:  { type: Number, required: true },
    status:      { type: String, required: true, enum: ['success', 'partial', 'failed'] },
    startedAt:   { type: Date, required: true },
    completedAt: { type: Date, required: true },
    errors:      { type: [ChunkErrorSchema], default: [] },
    snapshotId:  { type: String },
  },
  { collection: 'import_history', timestamps: false }
)

export const ImportHistory: Model<IImportHistory> =
  mongoose.models.ImportHistory ||
  mongoose.model<IImportHistory>('ImportHistory', ImportHistorySchema)
