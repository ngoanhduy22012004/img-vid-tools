import mongoose, { Schema, Document, Model } from 'mongoose'
import type { Operation, DynamicFieldDef } from '@/types/import'

export interface IEntityConfig extends Document {
  label: string
  endpoint: string
  operations: Operation[]
  upsertKey: string
  chunkSize: number
  fields: DynamicFieldDef[]
}

const FieldDefSchema = new Schema<DynamicFieldDef>(
  {
    key:        { type: String, required: true },
    label:      { type: String, required: true },
    type:       { type: String, required: true, enum: ['string', 'number', 'boolean'] },
    required:   { type: Boolean, required: true, default: false },
    min:        { type: Number },
    max:        { type: Number },
    pattern:    { type: String },
    enumValues: { type: String },
  },
  { _id: false }
)

const EntityConfigSchema = new Schema<IEntityConfig>(
  {
    label:      { type: String, required: true, unique: true },
    endpoint:   { type: String, required: true },
    operations: { type: [String], required: true, enum: ['create', 'update', 'upsert', 'delete'] },
    upsertKey:  { type: String, required: true },
    chunkSize:  { type: Number, required: true, default: 100 },
    fields:     { type: [FieldDefSchema], default: [] },
  },
  { collection: 'entity_configs', timestamps: true }
)

export const EntityConfigModel: Model<IEntityConfig> =
  mongoose.models.EntityConfig ||
  mongoose.model<IEntityConfig>('EntityConfig', EntityConfigSchema)
