export type Operation = 'create' | 'update' | 'upsert' | 'delete'
export type ImportStatus = 'idle' | 'running' | 'done' | 'error'
export type RunStatus = 'success' | 'partial' | 'failed'

export type FieldType =
  | 'string'    // plain text — min/max length, pattern, enum
  | 'integer'   // whole numbers — min/max value
  | 'float'     // decimal numbers — min/max value
  | 'boolean'   // true/false, coerces "yes"/"no"/"1"/"0"
  | 'email'     // email format validation
  | 'url'       // absolute URL validation
  | 'date'      // YYYY-MM-DD
  | 'datetime'  // ISO 8601 datetime
  | 'json'      // parsed JSON object or array
  | 'array'     // comma-separated → string[]/number[]
  | 'any'       // no validation, pass through

export type ArrayItemType = 'string' | 'integer' | 'float'

// ── Dynamic entity config (stored in MongoDB) ─────────────────────────

export interface DynamicFieldDef {
  key: string
  label: string
  type: FieldType
  required: boolean
  // string options
  min?: number
  max?: number
  pattern?: string
  enumValues?: string  // comma-separated
  // array options
  separator?: string   // default ","
  itemType?: ArrayItemType
}

export interface EntityConfigDoc {
  _id: string
  label: string
  endpoint: string
  operations: Operation[]
  upsertKey: string
  chunkSize: number
  fields: DynamicFieldDef[]
  createdAt: string
  updatedAt: string
}

// ── Validation ────────────────────────────────────────────────────────

export interface RowValidation {
  valid: boolean
  errors: Record<string, string>
}

// ── Import API ────────────────────────────────────────────────────────

export interface ImportRequest {
  entityId: string
  operation: Operation
  rows: Record<string, unknown>[]
  token: string
}

export interface ChunkError {
  chunkIndex: number
  message: string
  status?: number
}

export interface ImportResult {
  historyId: string
  totalRows: number
  successRows: number
  failedRows: number
  errors: ChunkError[]
}

export interface ImportApiResponse {
  success: boolean
  result?: ImportResult
  error?: string
}

// ── History ───────────────────────────────────────────────────────────

export interface ImportHistoryRecord {
  _id: string
  entity: string
  entityId: string
  operation: Operation
  totalRows: number
  successRows: number
  failedRows: number
  status: RunStatus
  startedAt: string
  completedAt: string
  errors: ChunkError[]
  snapshotId?: string
}

export interface ImportSnapshotRecord {
  _id: string
  importId: string
  entity: string
  entityId: string
  operation: Operation
  payload: Record<string, unknown>[]
  createdIds?: string[]
  createdAt: string
}

// ── Settings ──────────────────────────────────────────────────────────

export interface AppSettings {
  baseUrl: string
}
