import mongoose, { Schema, Document, Model } from 'mongoose'

export interface ISettings extends Document {
  key: string       // always 'global'
  baseUrl: string
}

const SettingsSchema = new Schema<ISettings>(
  {
    key: { type: String, required: true, unique: true, default: 'global' },
    baseUrl: { type: String, default: '' },
  },
  { collection: 'settings', timestamps: false }
)

export const Settings: Model<ISettings> =
  mongoose.models.Settings ||
  mongoose.model<ISettings>('Settings', SettingsSchema)
