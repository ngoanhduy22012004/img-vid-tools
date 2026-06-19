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

const ALL_TYPES = ['string', 'integer', 'float', 'boolean', 'email', 'url', 'date', 'datetime', 'json', 'array', 'any']

const FieldDefSchema = new Schema<DynamicFieldDef>(
  {
    key:        { type: String, required: true },
    label:      { type: String, required: true },
    type:       { type: String, required: true, enum: ALL_TYPES },
    required:   { type: Boolean, required: true, default: false },
    // string options
    min:        { type: Number },
    max:        { type: Number },
    pattern:    { type: String },
    enumValues: { type: String },
    // array options
    separator:  { type: String },
    itemType:   { type: String, enum: ['string', 'integer', 'float'] },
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
