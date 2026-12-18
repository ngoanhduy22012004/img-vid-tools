import mongoose, { Schema, Document, Model } from 'mongoose'
import type {
  HostStateDto,
  CrawlOptions, DiscoveryReport, JobCounters, JobMetrics, JobStatus, QualityReport, AuditEntry, JobAction,
} from '@/types/crawl'

export const JOB_STATUSES: JobStatus[] = [
  'discovered', 'queued', 'running', 'pausing', 'paused', 'completed', 'failed', 'stopped', 'interrupted', 'needs_operator',
]

export interface JobLease {
  workerId: string
  token: number
  expiresAt: Date
}

export interface IdempotencyEntry {
  key: string
  action: string
  result: Record<string, unknown>
  at: Date
}

export interface ICrawlJob extends Document {
  ownerId: string
  startUrl: string
  origin: string
  pathPrefix?: string
  status: JobStatus
  stateVersion: number
  runNo: number
  options: CrawlOptions
  discovery: DiscoveryReport
  discoveredAt: Date
  termsAck?: { by: string; at: Date }
  lease?: JobLease | null
  fencingSeq: number
  controlRequest?: 'pause' | 'stop' | null
  idempotency: IdempotencyEntry[]
  counters: JobCounters
  metrics: JobMetrics
  quality?: QualityReport
  stopReason?: string
  operatorReason?: string
  auditTrail: (Omit<AuditEntry, 'at'> & { at: Date })[]
  activeMsBefore: number
  runStartedAt?: Date
  startedAt?: Date
  completedAt?: Date
  lastRobotsCheckAt?: Date
  pagesSinceRobotsCheck: number
  retriesUsed: number
  /** BullMQ job id of the current queue entry (for recovery checks). */
  queueJobId?: string
  /** Automatic recoveries after lease expiry in the current run (capped, then operator). */
  autoRecoveries: number
  /** Rolling records-per-page history for anomaly detection (last 20). */
  recordHistory: number[]
  anomalyPages: number
  /** Per-host robots status, pages and exclusions for the current run (whole-domain crawls). */
  hostStates: HostStateDto[]
  createdAt: Date
  updatedAt: Date
}

export const EMPTY_COUNTERS: JobCounters = {
  queued: 0, fetched: 0, succeeded: 0, failed: 0, restricted: 0, skipped: 0,
  retries: 0, rateLimited: 0, records: 0, invalidRecords: 0, duplicateRecords: 0,
}

export const EMPTY_METRICS: JobMetrics = {
  statusDistribution: {}, responseTimeP50: 0, responseTimeP95: 0, consecutiveFailures: 0, pagesPerMin: 0, recordsPerPage: 0,
}

const AuditSchema = new Schema(
  {
    at:     { type: Date, required: true },
    actor:  { type: String, required: true },
    from:   { type: String, default: null },
    to:     { type: String, required: true },
    reason: { type: String, required: true },
  },
  { _id: false }
)

const CrawlJobSchema = new Schema<ICrawlJob>(
  {
    ownerId:      { type: String, required: true, index: true },
    startUrl:     { type: String, required: true },
    origin:       { type: String, required: true, index: true },
    pathPrefix:   { type: String },
    status:       { type: String, required: true, enum: JOB_STATUSES, index: true },
    stateVersion: { type: Number, required: true, default: 0 },
    runNo:        { type: Number, required: true, default: 0 },
    options:      { type: Schema.Types.Mixed, required: true },
    discovery:    { type: Schema.Types.Mixed, required: true },
    discoveredAt: { type: Date, required: true },
    termsAck:     { by: String, at: Date },
    lease: {
      type: new Schema({ workerId: String, token: Number, expiresAt: Date }, { _id: false }),
      default: null,
    },
    fencingSeq:     { type: Number, required: true, default: 0 },
    controlRequest: { type: String, enum: ['pause', 'stop', null], default: null },
    idempotency: {
      type: [new Schema({ key: String, action: String, result: Schema.Types.Mixed, at: Date }, { _id: false })],
      default: [],
    },
    counters:   { type: Schema.Types.Mixed, required: true, default: () => ({ ...EMPTY_COUNTERS }) },
    metrics:    { type: Schema.Types.Mixed, required: true, default: () => ({ ...EMPTY_METRICS }) },
    quality:    { type: Schema.Types.Mixed },
    stopReason: { type: String },
    operatorReason: { type: String },
    auditTrail: { type: [AuditSchema], default: [] },
    activeMsBefore: { type: Number, default: 0 },
    runStartedAt: { type: Date },
    startedAt:    { type: Date },
    completedAt:  { type: Date },
    lastRobotsCheckAt: { type: Date },
    pagesSinceRobotsCheck: { type: Number, default: 0 },
    retriesUsed: { type: Number, default: 0 },
    queueJobId: { type: String },
    autoRecoveries: { type: Number, default: 0 },
    recordHistory: { type: [Number], default: [] },
    anomalyPages: { type: Number, default: 0 },
    hostStates: { type: Schema.Types.Mixed, default: () => [] },
  },
  { collection: 'crawl_jobs', timestamps: true, minimize: false }
)

CrawlJobSchema.index({ status: 1, 'lease.expiresAt': 1 })
CrawlJobSchema.index({ ownerId: 1, createdAt: -1 })

export const CrawlJob: Model<ICrawlJob> =
  mongoose.models.CrawlJob || mongoose.model<ICrawlJob>('CrawlJob', CrawlJobSchema)

export type { JobAction }
