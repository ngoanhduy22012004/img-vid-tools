// Shared crawl types — imported by both the server (lib/crawler) and the UI.
// Keep this file free of server-only imports.

export type IncludeType = 'tables' | 'text' | 'links' | 'images'
export type RecordType = 'table' | 'text' | 'link' | 'image' | 'json'

export type ScopeMode = 'site' | 'domain'
export type UrlScheme = 'https' | 'http'

export interface CrawlOptions {
  /** 'site' = only the start host; 'domain' = `domain` and all its subdomains. */
  scopeMode: ScopeMode
  /** Domain mode only: e.g. "example.com" (covers example.com and *.example.com). */
  domain?: string
  /** Allowed protocols (defaults to the start URL's scheme). */
  schemes: UrlScheme[]
  maxPages: number
  maxDepth: number
  maxDurationMin: number
  minDelayMs: number
  concurrency: number
  pageTimeoutMs: number
  maxRetriesPerUrl: number
  include: IncludeType[]
  pathPrefix?: string
  maskPersonalData: boolean
  extraWaitMs: number
}

export type JobStatus =
  | 'discovered'
  | 'queued'
  | 'running'
  | 'pausing'
  | 'paused'
  | 'completed'
  | 'failed'
  | 'stopped'
  | 'interrupted'
  | 'needs_operator'

export type RobotsStatus = 'ok' | 'not_found' | 'forbidden' | 'unavailable'

export interface RobotsInfo {
  status: RobotsStatus
  httpStatus?: number
  fetchedAt: string
  sha256?: string
  crawlDelaySec?: number
  startUrlAllowed: boolean
  sitemaps: string[]
  ruleSummary?: string
}

export type DiscoveryVerdict = 'ok' | 'warning' | 'blocked' | 'unverified'

export interface DiscoveryReport {
  url: string
  finalUrl: string
  origin: string
  discoveredAt: string
  policyVersion: string
  verdict: DiscoveryVerdict
  reasons: string[]
  warnings: string[]
  robots: RobotsInfo
  sitemap: { found: boolean; urlCount: number; sampled: boolean }
  rendering: 'static' | 'dynamic' | 'unknown'
  responseKind: 'html' | 'json' | 'other'
  httpStatus?: number
  restrictions: string[]
  termsLinks: { text: string; href: string }[]
  resolvedIps: string[]
}

export interface JobCounters {
  queued: number
  fetched: number
  succeeded: number
  failed: number
  restricted: number
  skipped: number
  retries: number
  rateLimited: number
  records: number
  invalidRecords: number
  duplicateRecords: number
}

export interface JobMetrics {
  statusDistribution: Record<string, number>
  responseTimeP50: number
  responseTimeP95: number
  consecutiveFailures: number
  pagesPerMin: number
  recordsPerPage: number
}

export type QualityVerdict = 'pass' | 'warn' | 'fail'

export interface QualityTypeStats {
  type: RecordType
  total: number
  valid: number
  invalid: number
  duplicate: number
  malformed: number
  missingFields: { field: string; count: number }[]
  completeness: number // 0..1
}

export interface QualityReport {
  generatedAt: string
  verdict: QualityVerdict
  threshold: number
  byType: QualityTypeStats[]
  structureChangedPages: number
  anomalies: string[]
}

export interface AuditEntry {
  at: string
  actor: string
  from: JobStatus | null
  to: JobStatus
  reason: string
}

export interface JobSummaryDto {
  id: string
  ownerId: string
  startUrl: string
  origin: string
  /** Registrable domain of the start host: the default for a whole-domain crawl. */
  suggestedDomain: string
  status: JobStatus
  runNo: number
  options: CrawlOptions
  discovery: DiscoveryReport
  counters: JobCounters
  metrics: JobMetrics
  quality?: QualityReport
  stopReason?: string
  operatorReason?: string
  /** A stop was requested and the worker has not picked it up yet. */
  controlRequestPending?: boolean
  termsAcknowledgedAt?: string
  createdAt: string
  startedAt?: string
  completedAt?: string
  updatedAt: string
  parentJobId?: string
}

export interface HostStateDto {
  host: string
  origin: string
  robotsStatus: RobotsStatus
  robotsFetchedAt?: string
  robotsSha256?: string
  crawlDelaySec?: number
  pages: number
  excluded?: string
  firstSeenAt: string
}

export interface JobDetailDto extends JobSummaryDto {
  hosts: HostStateDto[]
  auditTrail: AuditEntry[]
  logs: { at: string; level: 'info' | 'warn' | 'error'; event: string; url?: string; message: string }[]
  recentPages: { url: string; depth: number; httpStatus?: number; state: string; outcome: string; fetchedAt?: string; title?: string; error?: string }[]
}

export type SheetKey =
  | 'summary' | 'quality' | 'pages' | 'urls' | 'text' | 'links' | 'images' | 'json' | 'tables' | 'rejected' | 'errors'

export interface SheetInfo {
  key: SheetKey
  name: string
  rowCount: number
  /** For the 'tables' key: number of individual tables (each becomes its own worksheet). */
  tableCount?: number
}

export interface PreviewColumn {
  key: string
  label: string
  kind?: 'text' | 'url' | 'number' | 'date' | 'bool'
}

export interface PreviewResponse {
  sheet: SheetKey
  columns: PreviewColumn[]
  rows: Record<string, unknown>[]
  page: number
  pageSize: number
  total: number
  /** When sheet === 'tables': which table is shown and how many exist. */
  tableIndex?: number
  tableCount?: number
  tableSource?: string
  tableCaption?: string
}

export type ExportStatus = 'queued' | 'running' | 'validating' | 'ready' | 'failed' | 'expired'

export interface ExportDto {
  id: string
  jobId: string
  status: ExportStatus
  sheets: SheetKey[]
  includeSensitive: boolean
  fileName: string
  sizeBytes?: number
  sha256?: string
  rowCounts?: Record<string, number>
  error?: string
  createdAt: string
  expiresAt: string
}

export type JobAction = 'pause' | 'resume' | 'stop' | 'acknowledge' | 'recrawl'

export interface ApiError {
  success: false
  error: string
  requestId?: string
  code?: string
}
