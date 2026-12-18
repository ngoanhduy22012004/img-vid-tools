// Central crawler configuration: defaults, hard caps and policies (Principle 2.5).
// Every other crawler module reads its limits from here; change behaviour here, not inline.
import type { CrawlOptions, IncludeType } from '@/types/crawl'

/** Bump when crawling rules change in a way that matters for audit (stored on every job). */
export const POLICY_VERSION = '1'

export const ROBOTS_UA_TOKEN = 'ImageToolsCrawler'
export const CRAWLER_USER_AGENT = `${ROBOTS_UA_TOKEN}/1.0 (+internal data tool; respects robots.txt)`

export const ALL_INCLUDE: IncludeType[] = ['tables', 'text', 'links', 'images']

export const DEFAULT_OPTIONS: CrawlOptions = {
  scopeMode: 'site',
  schemes: ['https'],
  maxPages: 20,
  maxDepth: 2,
  maxDurationMin: 30,
  minDelayMs: 1500,
  concurrency: 1,
  pageTimeoutMs: 30_000,
  maxRetriesPerUrl: 3,
  include: ALL_INCLUDE,
  maskPersonalData: true,
  extraWaitMs: 1000,
}

/** Hard caps enforced by the API schema, regardless of what the client sends. */
export const CAPS = {
  maxPages: 5_000,
  maxDepth: 50,
  maxDurationMin: 720,
  minDelayMsFloor: 1000,
  minDelayMsCeil: 60_000,
  concurrency: 3,
  pageTimeoutMs: 60_000,
  pageTimeoutMsFloor: 5_000,
  maxRetriesPerUrl: 5,
  extraWaitMs: 10_000,
} as const

export const FRONTIER = {
  /** Frontier size = maxPages × this factor, capped by maxSize. */
  sizeFactor: 5,
  maxSize: 25_000,
  maxUrlLength: 2048,
  maxQueryVariantsPerPath: 10,
  maxSegmentRepetition: 3,
  /** Max URLs matching the same date/calendar-like pattern. */
  maxPerDatePattern: 5,
  /** Query params removed during normalization (tracking / session ids). */
  stripParams: [/^utm_/i, /^fbclid$/i, /^gclid$/i, /^mc_(cid|eid)$/i, /^(phpsessid|jsessionid|sid|sessionid)$/i],
  binaryExtensions: /\.(pdf|zip|rar|7z|gz|tgz|tar|exe|msi|dmg|iso|apk|jpg|jpeg|png|gif|webp|avif|bmp|svg|ico|tiff?|mp3|wav|ogg|flac|mp4|m4v|mov|avi|mkv|webm|wmv|woff2?|ttf|otf|eot|css|js|mjs|map|xml|rss|atom|docx?|xlsx?|pptx?|csv)$/i,
} as const

export const DISCOVERY = {
  /** Report older than this is re-validated before a job may start. */
  staleAfterMs: 24 * 60 * 60 * 1000,
  robotsMaxBytes: 500 * 1024,
  sitemapMaxBytes: 5 * 1024 * 1024,
  maxRedirects: 5,
  /** Rendered text must be this many times larger than raw text to count as "dynamic". */
  dynamicRatio: 1.5,
  /** Re-check robots.txt during a job after this time or page count. */
  robotsRecheckMs: 30 * 60 * 1000,
  robotsRecheckPages: 200,
  /** Child sitemaps followed from a sitemap index, per host. */
  maxChildSitemaps: { site: 3, domain: 25 },
} as const

/** Whole-domain crawls (scopeMode 'domain'). */
export const DOMAIN = {
  /** Distinct hosts one job may visit (protects against wildcard-DNS host traps). */
  maxHosts: 100,
  /** Presets the UI applies when "Whole domain" is chosen (all editable within CAPS). */
  preset: { maxPages: 1_000, maxDepth: 50, maxDurationMin: 360 },
  /** Hosts kept in the job's host summary (audit + UI). */
  maxHostStates: 100,
} as const

export const FETCH = {
  maxResponseBytes: 10 * 1024 * 1024,
  /** Bytes allowed for subresources (scripts, XHR) fetched for the browser. */
  maxSubresourceBytes: 5 * 1024 * 1024,
  headersTimeoutMs: 15_000,
  maxRedirects: 5,
  /** Resource types the browser is never allowed to load. */
  blockedResourceTypes: ['media', 'font', 'image', 'manifest', 'texttrack', 'eventsource', 'websocket', 'other'] as string[],
  /** Max subresource requests per page (protects against request floods). */
  maxSubresourcesPerPage: 300,
} as const

export const BROWSER = {
  jsHeapMb: 512,
  viewport: { width: 1280, height: 900 },
} as const

export const RETRY = {
  baseDelayMs: 2_000,
  maxDelayMs: 60_000,
  /** Retries allowed per job = ceil(maxPages × this). */
  jobBudgetFactor: 0.1,
  minJobBudget: 3,
} as const

export const RATE = {
  /** Penalty applied after a 429/503 without Retry-After. Never reduced during a job. */
  penaltyAfter429Ms: 30_000,
  /** In-flight slot expiry: a crashed worker's slot frees itself after this. */
  inflightTtlMs: 120_000,
  maxRetryAfterMs: 15 * 60 * 1000,
} as const

export const CIRCUIT = {
  /** Consecutive network/5xx failures that open the breaker. */
  failureThreshold: 5,
  /** Consecutive 429/503 responses that open the breaker. */
  rateLimitThreshold: 3,
  /** Restricted pages (CAPTCHA/login/403) that require an operator. */
  restrictedThreshold: 3,
  /** Cool-down before a network-type breaker lets one probe through. */
  coolDownMs: 5 * 60 * 1000,
} as const

export const LEASE = {
  durationMs: 30_000,
  heartbeatMs: 10_000,
} as const

export const WORKER = {
  crawlConcurrency: 2,
  exportConcurrency: 1,
  sweepEveryMs: 60_000,
  retentionEveryMs: 24 * 60 * 60 * 1000,
  /** Re-read job control flags (pause/stop) every N ms while running. */
  controlPollMs: 2_000,
  checkpointEveryPages: 5,
} as const

export const QUALITY = {
  completenessThreshold: 0.8,
  /** Records/page dropping more than this fraction below the rolling average is an anomaly. */
  anomalyDropRatio: 0.5,
  /** Auto-pause when this fraction of processed pages is anomalous (after the warm-up). */
  anomalyPauseRatio: 0.5,
  anomalyWarmupPages: 5,
} as const

export const PII = {
  detectors: ['email', 'phone', 'card', 'iban'] as const,
} as const

export const RETENTION = {
  rawPagesDays: 7,
  recordsDays: 90,
  logsDays: 30,
  exportsDays: 7,
} as const

export const EXPORT = {
  maxRows: 1_000_000,
  /** A larger sheet continues in "Name (2)", "Name (3)"… (Excel's hard limit is 1,048,576). */
  maxRowsPerSheet: 500_000,
  maxWorksheets: 50,
  maxFileBytes: 200 * 1024 * 1024,
  maxCellChars: 32_767,
} as const

export const API = {
  maxBodyBytes: 16 * 1024,
  /** Requests per minute per user / per IP. */
  ratePerMin: 120,
  strictRatePerMin: 5, // discover, start, recrawl, export
  authCacheSec: 60,
  previewPageSize: 50,
} as const

export const RECRAWL_MIN_INTERVAL_MS = 60 * 60 * 1000

export function dataDir(): string {
  return process.env.CRAWLER_DATA_DIR || '.data/crawl'
}

export function frontierCap(maxPages: number): number {
  return Math.min(FRONTIER.maxSize, maxPages * FRONTIER.sizeFactor)
}

export function jobRetryBudget(maxPages: number): number {
  return Math.max(RETRY.minJobBudget, Math.ceil(maxPages * RETRY.jobBudgetFactor))
}
