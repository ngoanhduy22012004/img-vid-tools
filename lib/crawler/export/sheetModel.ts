// Server only. One definition of every sheet, used by BOTH the preview API and the Excel
// export, so the preview shows exactly what the file will contain.
import { CrawlFrontier } from '@/models/CrawlFrontier'
import type { ICrawlJob } from '@/models/CrawlJob'
import { CrawlPage } from '@/models/CrawlPage'
import { CrawlRawPage } from '@/models/CrawlRawPage'
import { CrawlRecord, type ICrawlRecord } from '@/models/CrawlRecord'
import type { HostStateDto, PreviewColumn, PreviewResponse, RecordType, SheetInfo, SheetKey } from '@/types/crawl'
import { processPage, type ProcessedRecord } from '../process/processPage'
import { inScope, scopeFromJob } from '../security/urlGuard'
import { coerceCell, sanitizeCell, uniqueHeaders } from './sanitize'
import { classifyUrl, frontierKeyOf, type FrontierFact, type UrlContext } from './urlStatus'
import type { RawHtmlExtraction } from '../extract/html'
import type { FilterQuery } from 'mongoose'

export const SHEET_ORDER: SheetKey[] = ['summary', 'quality', 'pages', 'urls', 'text', 'links', 'images', 'json', 'tables', 'rejected', 'errors']

export const SHEET_LABEL: Record<SheetKey, string> = {
  summary: 'Summary', quality: 'Quality', pages: 'Pages', urls: 'All URLs', text: 'Text', links: 'Links', images: 'Images',
  json: 'JSON', tables: 'Tables', rejected: 'Rejected', errors: 'Errors',
}

const RECORD_SHEETS: Partial<Record<SheetKey, RecordType>> = { text: 'text', links: 'link', images: 'image', json: 'json' }

export type Row = Record<string, unknown>

export class SensitiveUnavailableError extends Error {
  constructor() {
    super('Unmasked data is no longer available (raw pages are kept for 7 days). Export without personal data instead.')
    this.name = 'SensitiveUnavailableError'
  }
}

const iso = (d?: Date | string | null) => (d ? new Date(d).toISOString() : '')

// ── Record source: masked (stored) or unmasked (re-derived from raw pages, authorized only) ──

interface SourceRecord {
  type: RecordType
  data: Record<string, unknown>
  valid: boolean
  issues: string[]
  sourceUrl: string
  fetchedAt: Date
  seenOnCount: number
}

function recordFilter(job: ICrawlJob, type?: RecordType, valid?: boolean): FilterQuery<ICrawlRecord> {
  const f: FilterQuery<ICrawlRecord> = { jobId: String(job._id), runNo: job.runNo }
  if (type) f.type = type
  if (valid !== undefined) f.valid = valid
  return f
}

export async function* iterateRecords(job: ICrawlJob, opts: { type?: RecordType; valid?: boolean; includeSensitive: boolean }): AsyncGenerator<SourceRecord> {
  if (!opts.includeSensitive) {
    const cursor = CrawlRecord.find(recordFilter(job, opts.type, opts.valid)).sort({ seq: 1 }).lean().cursor()
    for await (const r of cursor) {
      yield { type: r.type, data: r.data, valid: r.valid, issues: r.issues, sourceUrl: r.sourceUrl, fetchedAt: r.fetchedAt, seenOnCount: r.seenOn?.length ?? 1 }
    }
    return
  }
  // Authorized unmasked export: re-run the same processor on raw pages with masking off.
  const jobId = String(job._id)
  const scope = scopeFromJob(job)
  const pages = await CrawlPage.find({ jobId, runNo: job.runNo, outcome: { $in: ['ok', 'unchanged'] } }, { normalizedUrl: 1, url: 1, finalUrl: 1, fetchedAt: 1 }).sort({ fetchedAt: 1 }).lean()
  const seen = new Set<string>()
  for (const p of pages) {
    const raw = await CrawlRawPage.findOne({ jobId, runNo: job.runNo, normalizedUrl: p.normalizedUrl }).lean()
    if (!raw || (raw.payload as { truncated?: boolean }).truncated) throw new SensitiveUnavailableError()
    const payload = raw.payload as Record<string, unknown>
    const records: ProcessedRecord[] = processPage({
      pageUrl: p.finalUrl || p.url,
      origin: job.origin,
      isInternal: u => inScope(u, scope),
      html: payload.kind === 'html' ? (payload as unknown as RawHtmlExtraction) : undefined,
      json: payload.kind === 'json' ? JSON.parse(String(payload.body)) : undefined,
      include: job.options.include,
      maskPersonalData: false,
    })
    for (const r of records) {
      if (opts.type && r.type !== opts.type) continue
      if (opts.valid !== undefined && r.valid !== opts.valid) continue
      if (seen.has(r.type + r.recordHash)) continue
      seen.add(r.type + r.recordHash)
      yield { type: r.type, data: r.data, valid: r.valid, issues: r.issues, sourceUrl: p.url, fetchedAt: p.fetchedAt, seenOnCount: 1 }
    }
  }
}

// ── Columns ──────────────────────────────────────────────────────────────

const FIXED_COLUMNS: Partial<Record<SheetKey, PreviewColumn[]>> = {
  summary: [{ key: 'field', label: 'Field' }, { key: 'value', label: 'Value' }],
  quality: [
    { key: 'type', label: 'Type' }, { key: 'total', label: 'Total', kind: 'number' }, { key: 'valid', label: 'Valid', kind: 'number' },
    { key: 'invalid', label: 'Invalid', kind: 'number' }, { key: 'duplicate', label: 'Duplicates merged', kind: 'number' },
    { key: 'malformed', label: 'Malformed (fixed)', kind: 'number' }, { key: 'completeness', label: 'Completeness %', kind: 'number' },
    { key: 'missing', label: 'Most missing fields' },
  ],
  pages: [
    { key: 'url', label: 'URL', kind: 'url' }, { key: 'host', label: 'Host' }, { key: 'depth', label: 'Depth', kind: 'number' }, { key: 'httpStatus', label: 'HTTP Status', kind: 'number' },
    { key: 'outcome', label: 'Outcome' }, { key: 'title', label: 'Title' }, { key: 'kind', label: 'Kind' },
    { key: 'records', label: 'Records', kind: 'number' }, { key: 'structureChanged', label: 'Structure Changed', kind: 'bool' },
    { key: 'anomaly', label: 'Extraction Anomaly', kind: 'bool' }, { key: 'version', label: 'Version', kind: 'number' },
    { key: 'fetchedAt', label: 'Fetched At', kind: 'date' }, { key: 'error', label: 'Error' },
  ],
  text: [
    { key: 'sourceUrl', label: 'Source URL', kind: 'url' }, { key: 'tag', label: 'Tag' }, { key: 'text', label: 'Text' },
    { key: 'seenOn', label: 'Seen On Pages', kind: 'number' }, { key: 'fetchedAt', label: 'Fetched At', kind: 'date' },
  ],
  links: [
    { key: 'sourceUrl', label: 'Source URL', kind: 'url' }, { key: 'text', label: 'Text' }, { key: 'href', label: 'Href', kind: 'url' },
    { key: 'kind', label: 'Kind' }, { key: 'internal', label: 'Internal', kind: 'bool' }, { key: 'rel', label: 'Rel' }, { key: 'fetchedAt', label: 'Fetched At', kind: 'date' },
  ],
  images: [
    { key: 'sourceUrl', label: 'Source URL', kind: 'url' }, { key: 'alt', label: 'Alt' }, { key: 'src', label: 'Src', kind: 'url' },
    { key: 'fetchedAt', label: 'Fetched At', kind: 'date' },
  ],
  rejected: [
    { key: 'type', label: 'Type' }, { key: 'sourceUrl', label: 'Source URL', kind: 'url' }, { key: 'issues', label: 'Issues' },
    { key: 'data', label: 'Data' }, { key: 'fetchedAt', label: 'Fetched At', kind: 'date' },
  ],
  urls: [
    { key: 'url', label: 'URL', kind: 'url' }, { key: 'host', label: 'Host' }, { key: 'kind', label: 'Kind' },
    { key: 'status', label: 'Status' }, { key: 'reason', label: 'Reason' }, { key: 'inScope', label: 'In Scope', kind: 'bool' },
    { key: 'text', label: 'Link Text' }, { key: 'foundOn', label: 'First Found On', kind: 'url' }, { key: 'timesFound', label: 'Times Found', kind: 'number' },
  ],
  errors: [
    { key: 'url', label: 'URL', kind: 'url' }, { key: 'host', label: 'Host' }, { key: 'outcome', label: 'Outcome' }, { key: 'httpStatus', label: 'HTTP Status', kind: 'number' },
    { key: 'attempts', label: 'Attempts', kind: 'number' }, { key: 'error', label: 'Last Error' }, { key: 'at', label: 'At', kind: 'date' },
  ],
}

export async function jsonKeys(job: ICrawlJob): Promise<string[]> {
  const rows = await CrawlRecord.aggregate<{ _id: string }>([
    { $match: { jobId: String(job._id), runNo: job.runNo, type: 'json', valid: true } },
    // Deterministic column order: first row the key appears in, then its position in that row,
    // then the key name. Columns and rows are built from separate calls, so ties must not exist.
    { $unwind: { path: '$data.fields', includeArrayIndex: 'pos' } },
    { $group: { _id: '$data.fields.k', first: { $min: { $add: [{ $multiply: ['$seq', 10_000] }, '$pos'] } } } },
    { $sort: { first: 1, _id: 1 } },
    { $limit: 200 },
  ])
  return rows.map(r => r._id)
}

export async function columnsFor(job: ICrawlJob, key: SheetKey): Promise<PreviewColumn[]> {
  if (key === 'json') {
    const keys = await jsonKeys(job)
    return [
      { key: 'sourceUrl', label: 'Source URL', kind: 'url' },
      ...keys.map((k, i) => ({ key: `f${i}`, label: k })),
      { key: 'fetchedAt', label: 'Fetched At', kind: 'date' },
    ]
  }
  return FIXED_COLUMNS[key] ?? []
}

// ── Rows ─────────────────────────────────────────────────────────────────

const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

function summaryRows(job: ICrawlJob): Row[] {
  const d = job.discovery
  const c = job.counters
  const scope = scopeFromJob(job)
  const hosts = (job.hostStates ?? []) as HostStateDto[]
  const hostRows: [string, unknown][] = hosts.map(h => [
    `Host: ${h.host}`,
    [`${h.pages} page(s)`, `robots.txt ${h.robotsStatus}`, h.crawlDelaySec ? `crawl-delay ${h.crawlDelaySec}s` : '', h.excluded ? `excluded: ${h.excluded}` : '']
      .filter(Boolean).join(' · '),
  ])
  return [
    ['Job ID', String(job._id)], ['Start URL', job.startUrl], ['Site (origin)', job.origin],
    ['Scope', scope.mode === 'domain' ? `Whole domain: ${scope.domain} and all subdomains` : 'This site only'],
    ['Protocols', scope.schemes.join(' + ')], ['Path prefix', scope.pathPrefix || '—'],
    ['Owner', job.ownerId], ['Run', job.runNo], ['Status', job.status], ['Stop reason', job.stopReason || ''],
    ['Created', iso(job.createdAt)], ['Started', iso(job.startedAt)], ['Completed', iso(job.completedAt)],
    ['Max pages', job.options.maxPages], ['Max depth', job.options.maxDepth], ['Delay between requests (ms)', job.options.minDelayMs],
    ['Personal data masked', job.options.maskPersonalData ? 'yes' : 'no'],
    ['robots.txt status', d?.robots?.status ?? ''], ['robots.txt checked', d?.robots?.fetchedAt ?? ''],
    ['robots.txt crawl-delay (s)', d?.robots?.crawlDelaySec ?? ''], ['Crawling policy version', d?.policyVersion ?? ''],
    ['Terms of Service acknowledged', job.termsAck ? `${job.termsAck.by} at ${iso(job.termsAck.at)}` : 'no'],
    ['Pages fetched', c.fetched], ['Pages succeeded', c.succeeded], ['Pages failed', c.failed], ['Pages restricted', c.restricted],
    ['Pages skipped', c.skipped], ['Retries', c.retries], ['Rate-limited responses', c.rateLimited],
    ['Quality verdict', job.quality?.verdict ?? ''],
    ['Hosts visited', hosts.length || 1],
    ...hostRows,
  ].map(([field, value]) => ({ field, value }))
}

function qualityRows(job: ICrawlJob): Row[] {
  const q = job.quality
  if (!q) return []
  const rows: Row[] = q.byType.map(t => ({
    type: t.type, total: t.total, valid: t.valid, invalid: t.invalid, duplicate: t.duplicate, malformed: t.malformed,
    completeness: Math.round(t.completeness * 1000) / 10,
    missing: t.missingFields.slice(0, 5).map(m => `${m.field} (${m.count})`).join(', '),
  }))
  rows.push({ type: `Verdict: ${q.verdict}`, missing: `Threshold ${Math.round(q.threshold * 100)}%` })
  for (const a of q.anomalies) rows.push({ type: 'Note', missing: a })
  return rows
}

function recordRow(key: SheetKey, r: SourceRecord, jsonKeyIndex?: Map<string, number>): Row {
  const d = r.data
  switch (key) {
    case 'text': return { sourceUrl: r.sourceUrl, tag: d.tag, text: d.text, seenOn: r.seenOnCount, fetchedAt: r.fetchedAt }
    case 'links': return { sourceUrl: r.sourceUrl, text: d.text, href: d.href, kind: d.kind ?? 'link', internal: d.internal, rel: d.rel ?? '', fetchedAt: r.fetchedAt }
    case 'images': return { sourceUrl: r.sourceUrl, alt: d.alt, src: d.src, fetchedAt: r.fetchedAt }
    case 'json': {
      const row: Row = { sourceUrl: r.sourceUrl, fetchedAt: r.fetchedAt }
      for (const f of (d.fields as { k: string; v: unknown }[]) ?? []) {
        const i = jsonKeyIndex?.get(f.k)
        if (i !== undefined) row[`f${i}`] = coerceCell(f.v)
      }
      return row
    }
    case 'rejected':
      return { type: r.type, sourceUrl: r.sourceUrl, issues: r.issues.join(', '), data: JSON.stringify(d).slice(0, 2000), fetchedAt: r.fetchedAt }
    default:
      return {}
  }
}

export async function* iterateSheetRows(job: ICrawlJob, key: SheetKey, includeSensitive: boolean): AsyncGenerator<Row> {
  const jobId = String(job._id)
  switch (key) {
    case 'summary':
      yield* summaryRows(job)
      return
    case 'quality':
      yield* qualityRows(job)
      return
    case 'pages': {
      const cursor = CrawlPage.find({ jobId, runNo: job.runNo }).sort({ fetchedAt: 1 }).lean().cursor()
      for await (const p of cursor) {
        yield {
          url: p.url, host: hostOf(p.url), depth: p.depth, httpStatus: p.httpStatus ?? null, outcome: p.outcome, title: p.title ?? '', kind: p.kind ?? '',
          records: p.recordCount, structureChanged: p.structureChanged, anomaly: p.anomaly, version: p.version, fetchedAt: p.fetchedAt, error: p.error ?? '',
        }
      }
      return
    }
    case 'errors': {
      const cursor = CrawlFrontier.find({ jobId, runNo: job.runNo, state: { $in: ['failed', 'skipped'] } }).sort({ createdAt: 1 }).lean().cursor()
      for await (const f of cursor) {
        const page = await CrawlPage.findOne({ jobId, runNo: job.runNo, normalizedUrl: f.normalizedUrl }, { httpStatus: 1, fetchedAt: 1 }).lean()
        yield { url: f.url, host: f.host ?? hostOf(f.url), outcome: f.outcome ?? f.state, httpStatus: page?.httpStatus ?? null, attempts: f.attempts, error: f.lastError ?? '', at: page?.fetchedAt ?? f.createdAt }
      }
      return
    }
    case 'urls':
      yield* allUrlRows(job, includeSensitive)
      return
    case 'rejected': {
      for await (const r of iterateRecords(job, { valid: false, includeSensitive })) yield recordRow('rejected', r)
      return
    }
    case 'json': {
      const keys = await jsonKeys(job)
      const index = new Map(keys.map((k, i) => [k, i]))
      for await (const r of iterateRecords(job, { type: 'json', valid: true, includeSensitive })) yield recordRow('json', r, index)
      return
    }
    default: {
      const type = RECORD_SHEETS[key]
      if (!type) return
      for await (const r of iterateRecords(job, { type, valid: true, includeSensitive })) yield recordRow(key, r)
    }
  }
}

// ── All URLs (every URL found, with crawl status and reason) ───────────────

const ACTIVE_JOB = new Set(['queued', 'running', 'pausing'])

interface FrontierRow {
  url: string
  normalizedUrl: string
  state: string
  outcome?: string
  lastError?: string
  parentUrl?: string
  depth: number
}

async function urlContext(job: ICrawlJob) {
  const scope = scopeFromJob(job)
  const ctx: UrlContext = {
    scope,
    ignoreScheme: scope.schemes.length > 1,
    excludedHosts: new Map(((job.hostStates ?? []) as HostStateDto[]).filter(h => h.excluded).map(h => [h.host.toLowerCase(), h.excluded!])),
    jobActive: ACTIVE_JOB.has(job.status),
  }
  const jobId = String(job._id)
  const [frontier, pages] = await Promise.all([
    CrawlFrontier.find({ jobId, runNo: job.runNo }, { url: 1, normalizedUrl: 1, state: 1, outcome: 1, lastError: 1, parentUrl: 1, depth: 1 }).sort({ createdAt: 1 }).lean<FrontierRow[]>(),
    CrawlPage.find({ jobId, runNo: job.runNo }, { normalizedUrl: 1, httpStatus: 1 }).lean(),
  ])
  const status = new Map(pages.map(p => [p.normalizedUrl, p.httpStatus as number | undefined]))
  const facts = new Map<string, FrontierFact & { row: FrontierRow }>()
  for (const f of frontier) {
    facts.set(f.normalizedUrl, { state: f.state, outcome: f.outcome, lastError: f.lastError, httpStatus: status.get(f.normalizedUrl), row: f })
  }
  return { ctx, frontier, facts }
}

/** How a URL that is only known from the frontier got there. */
function frontierKind(f: FrontierRow): string {
  if (f.parentUrl === 'sitemap') return 'sitemap'
  if (f.outcome === 'duplicate' && /redirect/i.test(f.lastError ?? '')) return 'redirect'
  if (f.depth === 0 && !f.parentUrl) return 'start URL'
  return 'link'
}

/** Unique link-record hrefs in first-seen order (masked unless an authorized unmasked export). */
async function collectFoundUrls(job: ICrawlJob, includeSensitive: boolean) {
  const found = new Map<string, { kind: string; foundOn: string; times: number; text: string }>()
  for await (const r of iterateRecords(job, { type: 'link', includeSensitive })) {
    const href = String(r.data.href ?? '')
    if (!href) continue
    const kind = String(r.data.kind ?? 'link')
    const text = String(r.data.text ?? '')
    const f = found.get(href)
    if (!f) {
      found.set(href, { kind, foundOn: r.sourceUrl, times: r.seenOnCount, text })
      continue
    }
    f.times += r.seenOnCount
    if (!f.text && text) f.text = text
    if (kind === 'link' || kind === 'area') f.kind = kind // a real link wins over an embed of the same URL
  }
  return found
}

async function* allUrlRows(job: ICrawlJob, includeSensitive: boolean): AsyncGenerator<Row> {
  const [{ ctx, frontier, facts }, found] = await Promise.all([urlContext(job), collectFoundUrls(job, includeSensitive)])
  const covered = new Set<string>()
  for (const [href, f] of found) {
    const key = frontierKeyOf(href, ctx.ignoreScheme)
    if (key) covered.add(key)
    const fact = key ? facts.get(key) : undefined
    const v = classifyUrl(href, f.kind, fact, ctx)
    yield { url: href, host: hostOf(href), kind: f.kind, status: v.status, reason: v.reason, inScope: v.inScope, text: f.text, foundOn: f.foundOn, timesFound: f.times }
  }
  // URLs known only to the frontier: start URL, sitemap entries, redirect targets.
  for (const f of frontier) {
    if (covered.has(f.normalizedUrl)) continue
    const v = classifyUrl(f.url, frontierKind(f), facts.get(f.normalizedUrl), ctx)
    yield {
      url: f.url, host: hostOf(f.url), kind: frontierKind(f), status: v.status, reason: v.reason, inScope: v.inScope, text: '',
      foundOn: f.parentUrl && f.parentUrl !== 'sitemap' ? f.parentUrl : '', timesFound: 1,
    }
  }
}

/** Same row count as allUrlRows(job, false), without building rows. */
async function countAllUrls(job: ICrawlJob): Promise<number> {
  const scope = scopeFromJob(job)
  const ignoreScheme = scope.schemes.length > 1
  const jobId = String(job._id)
  const [hrefs, frontier] = await Promise.all([
    CrawlRecord.distinct('data.href', { jobId, runNo: job.runNo, type: 'link' }) as Promise<unknown[]>,
    CrawlFrontier.find({ jobId, runNo: job.runNo }, { normalizedUrl: 1 }).lean(),
  ])
  const covered = new Set<string>()
  let n = 0
  for (const h of hrefs) {
    if (typeof h !== 'string' || !h) continue
    n++
    const key = frontierKeyOf(h, ignoreScheme)
    if (key) covered.add(key)
  }
  for (const f of frontier) if (!covered.has(f.normalizedUrl)) n++
  return n
}

// ── Tables (one worksheet per table) ─────────────────────────────────────

export interface TableSheet {
  index: number
  caption: string
  sourceUrl: string
  fetchedAt: Date
  header: string[]
  rows: unknown[][]
}

export function toTableSheet(r: SourceRecord, index: number): TableSheet {
  const d = r.data as { caption: string; header: string[]; rows: string[][] }
  return {
    index,
    caption: d.caption ?? '',
    sourceUrl: r.sourceUrl,
    fetchedAt: r.fetchedAt,
    header: uniqueHeaders(d.header ?? []),
    rows: (d.rows ?? []).map(row => row.map(coerceCell)),
  }
}

export async function* iterateTables(job: ICrawlJob, includeSensitive: boolean): AsyncGenerator<TableSheet> {
  let i = 0
  for await (const r of iterateRecords(job, { type: 'table', valid: true, includeSensitive })) yield toTableSheet(r, i++)
}

// ── Sheet list + counts ──────────────────────────────────────────────────

export async function listSheets(job: ICrawlJob): Promise<SheetInfo[]> {
  const jobId = String(job._id)
  const counts = await CrawlRecord.aggregate<{ _id: { t: RecordType; v: boolean }; n: number }>([
    { $match: { jobId, runNo: job.runNo } },
    { $group: { _id: { t: '$type', v: '$valid' }, n: { $sum: 1 } } },
  ])
  const count = (t: RecordType, v = true) => counts.find(c => c._id.t === t && c._id.v === v)?.n ?? 0
  const rejected = counts.filter(c => !c._id.v).reduce((s, c) => s + c.n, 0)
  const [pages, errors] = await Promise.all([
    CrawlPage.countDocuments({ jobId, runNo: job.runNo }),
    CrawlFrontier.countDocuments({ jobId, runNo: job.runNo, state: { $in: ['failed', 'skipped'] } }),
  ])
  const tableCount = count('table')
  const tableRows = tableCount
    ? (await CrawlRecord.aggregate<{ n: number }>([
        { $match: { jobId, runNo: job.runNo, type: 'table', valid: true } },
        { $group: { _id: null, n: { $sum: { $size: '$data.rows' } } } },
      ]))[0]?.n ?? 0
    : 0
  const all: SheetInfo[] = [
    { key: 'summary', name: SHEET_LABEL.summary, rowCount: summaryRows(job).length },
    { key: 'quality', name: SHEET_LABEL.quality, rowCount: qualityRows(job).length },
    { key: 'pages', name: SHEET_LABEL.pages, rowCount: pages },
    { key: 'urls', name: SHEET_LABEL.urls, rowCount: await countAllUrls(job) },
    { key: 'text', name: SHEET_LABEL.text, rowCount: count('text') },
    { key: 'links', name: SHEET_LABEL.links, rowCount: count('link') },
    { key: 'images', name: SHEET_LABEL.images, rowCount: count('image') },
    { key: 'json', name: SHEET_LABEL.json, rowCount: count('json') },
    { key: 'tables', name: SHEET_LABEL.tables, rowCount: tableRows, tableCount },
    { key: 'rejected', name: SHEET_LABEL.rejected, rowCount: rejected },
    { key: 'errors', name: SHEET_LABEL.errors, rowCount: errors },
  ]
  // Data sheets with no rows are omitted; Summary/Quality/Pages always present.
  return all.filter(s => ['summary', 'quality', 'pages'].includes(s.key) || s.rowCount > 0 || (s.tableCount ?? 0) > 0)
}

// ── Preview (server-side pagination, sort, filter) ───────────────────────

export interface PreviewQuery {
  page: number
  pageSize: number
  q?: string
  sort?: string
  dir?: 'asc' | 'desc'
  tableIndex?: number
}

function matches(row: Row, q: string): boolean {
  const needle = q.toLowerCase()
  return Object.values(row).some(v => v !== null && v !== undefined && String(v instanceof Date ? v.toISOString() : v).toLowerCase().includes(needle))
}

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0
  if (a === null || a === undefined || a === '') return 1
  if (b === null || b === undefined || b === '') return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (a instanceof Date && b instanceof Date) return a.getTime() - b.getTime()
  return String(a).localeCompare(String(b), undefined, { numeric: true })
}

const PREVIEW_SCAN_LIMIT = 20_000

function serialize(row: Row): Row {
  const out: Row = {}
  for (const [k, v] of Object.entries(row)) {
    const s = sanitizeCell(v)
    out[k] = s instanceof Date ? s.toISOString() : s
  }
  return out
}

/**
 * Preview rows come from the same iterators the export uses. Filtering/sorting is done over at
 * most PREVIEW_SCAN_LIMIT rows (the response says when that cap applied via `total`).
 */
export async function previewRows(job: ICrawlJob, key: SheetKey, query: PreviewQuery): Promise<PreviewResponse> {
  const { page, pageSize } = query
  if (key === 'tables') {
    const tableCount = await CrawlRecord.countDocuments(recordFilter(job, 'table', true))
    const idx = Math.min(Math.max(query.tableIndex ?? 0, 0), Math.max(tableCount - 1, 0))
    const rec = await CrawlRecord.findOne(recordFilter(job, 'table', true)).sort({ seq: 1 }).skip(idx).lean()
    if (!rec) return { sheet: key, columns: [], rows: [], page, pageSize, total: 0, tableIndex: 0, tableCount: 0 }
    const t = toTableSheet({ ...rec, seenOnCount: 1 }, idx)
    const columns: PreviewColumn[] = t.header.map((h, i) => ({ key: `c${i}`, label: h }))
    let rows: Row[] = t.rows.map(r => Object.fromEntries(r.map((v, i) => [`c${i}`, v])))
    if (query.q) rows = rows.filter(r => matches(r, query.q!))
    if (query.sort) rows.sort((a, b) => compare(a[query.sort!], b[query.sort!]) * (query.dir === 'desc' ? -1 : 1))
    return {
      sheet: key, columns, rows: rows.slice(page * pageSize, (page + 1) * pageSize).map(serialize), page, pageSize, total: rows.length,
      tableIndex: idx, tableCount, tableSource: t.sourceUrl, tableCaption: t.caption,
    }
  }

  const columns = await columnsFor(job, key)
  const needsScan = !!query.q || !!query.sort
  if (!needsScan) {
    // Fast path: stream only up to the requested page.
    const rows: Row[] = []
    let i = 0
    const start = page * pageSize
    for await (const row of iterateSheetRows(job, key, false)) {
      if (i >= start && i < start + pageSize) rows.push(serialize(row))
      i++
      if (i >= start + pageSize) break
    }
    const info = (await listSheets(job)).find(s => s.key === key)
    return { sheet: key, columns, rows, page, pageSize, total: info?.rowCount ?? rows.length }
  }
  const all: Row[] = []
  for await (const row of iterateSheetRows(job, key, false)) {
    if (!query.q || matches(row, query.q)) all.push(row)
    if (all.length >= PREVIEW_SCAN_LIMIT) break
  }
  if (query.sort && columns.some(c => c.key === query.sort)) {
    all.sort((a, b) => compare(a[query.sort!], b[query.sort!]) * (query.dir === 'desc' ? -1 : 1))
  }
  return { sheet: key, columns, rows: all.slice(page * pageSize, (page + 1) * pageSize).map(serialize), page, pageSize, total: all.length }
}
