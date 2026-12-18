// Pure processing: raw extraction → cleaned, validated, de-duplicable, PII-masked records.
// Invalid/malformed records are kept with issues (quarantine), never silently dropped.
import { createHash } from 'node:crypto'
import { z } from 'zod'
import type { IncludeType, RecordType } from '@/types/crawl'
import type { RawHtmlExtraction } from '../extract/html'
import { extractJsonRows } from '../extract/json'
import { cleanText, cleanUrl, stableStringify } from './clean'
import { maskRecord, type PiiKind } from './pii'

export interface ProcessedRecord {
  type: RecordType
  data: Record<string, unknown>
  valid: boolean
  issues: string[]
  recordHash: string
  piiFound: PiiKind[]
  piiMasked: boolean
  missing: string[]
  filled: number
  expected: number
}

export interface ProcessInput {
  pageUrl: string
  origin: string
  /** Decides the link record's `internal` flag (the crawl scope); defaults to same-origin. */
  isInternal?: (url: URL) => boolean
  html?: RawHtmlExtraction
  json?: unknown
  include: IncludeType[]
  maskPersonalData: boolean
}

const hashOf = (type: RecordType, data: unknown) =>
  createHash('sha256').update(type).update('\u0000').update(stableStringify(data)).digest('hex')

// ── Validation rules per record type ────────────────────────────────────
const httpUrl = z.string().refine(v => cleanUrl(v) !== null, 'invalid_url')
const RULES = {
  text: z.object({ tag: z.string().min(1), text: z.string().min(1, 'empty_text') }),
  link: z.object({ text: z.string(), href: httpUrl, internal: z.boolean(), kind: z.string().optional() }),
  image: z.object({ alt: z.string(), src: httpUrl }),
  table: z.object({
    caption: z.string(),
    header: z.array(z.string()).min(1, 'no_columns'),
    rows: z.array(z.array(z.string())).min(1, 'no_rows'),
  }),
  json: z.object({ fields: z.array(z.object({ k: z.string(), v: z.unknown() })).min(1, 'no_fields') }),
} satisfies Record<RecordType, z.ZodTypeAny>

function finalize(
  type: RecordType,
  data: Record<string, unknown>,
  issues: string[],
  missing: string[],
  expected: number,
  mask: boolean
): ProcessedRecord {
  const check = RULES[type].safeParse(data)
  const allIssues = [...issues]
  if (!check.success) for (const i of check.error.issues) allIssues.push(i.message.startsWith('Invalid') ? `invalid_${i.path.join('.') || type}` : i.message)
  const recordHash = hashOf(type, data)
  const masked = mask ? maskRecord(data) : { data, found: [] as PiiKind[] }
  return {
    type,
    data: masked.data,
    valid: check.success,
    issues: Array.from(new Set(allIssues)),
    recordHash,
    piiFound: masked.found,
    piiMasked: mask && masked.found.length > 0,
    missing,
    filled: expected - missing.length,
    expected,
  }
}

function processTable(t: RawHtmlExtraction['tables'][number], mask: boolean): ProcessedRecord {
  const issues: string[] = []
  const rows = t.rows.map(r => r.map(c => cleanText(c, 5000)))
  const nonEmpty = rows.filter(r => r.some(c => c !== ''))
  if (nonEmpty.length < rows.length) issues.push('empty_rows_removed')
  const headerCount = Math.min(t.headerRows, nonEmpty.length)
  let header = headerCount > 0 ? nonEmpty[headerCount - 1] : []
  let body = nonEmpty.slice(headerCount)
  const width = Math.max(header.length, ...body.map(r => r.length), 0)
  if (body.some(r => r.length !== width) || (header.length && header.length !== width)) issues.push('ragged_rows_padded')
  const missing: string[] = []
  if (headerCount === 0) {
    header = Array.from({ length: width }, (_, i) => `Column ${i + 1}`)
    missing.push('header')
  } else {
    header = [...header, ...Array.from({ length: width - header.length }, (_, i) => `Column ${header.length + i + 1}`)]
    header = header.map((h, i) => h || `Column ${i + 1}`)
  }
  body = body.map(r => (r.length < width ? [...r, ...Array(width - r.length).fill('')] : r))
  if (body.length === 0 && headerCount > 0) {
    // A header-only table is kept as malformed with its header as the only row.
    issues.push('header_only')
    body = [header]
  }
  const caption = cleanText(t.caption, 500)
  if (!caption) missing.push('caption')
  return finalize('table', { caption, header, rows: body, columnCount: width }, issues, missing, 2, mask)
}

export function processPage(input: ProcessInput): ProcessedRecord[] {
  const out: ProcessedRecord[] = []
  const mask = input.maskPersonalData
  const inc = new Set(input.include)

  if (input.json !== undefined) {
    for (const row of extractJsonRows(input.json)) {
      // Stored as key/value pairs: flattened keys contain dots, which are unsafe as Mongo field names.
      const fields: { k: string; v: unknown }[] = []
      const missing: string[] = []
      for (const [k, v] of Object.entries(row)) {
        const value = typeof v === 'string' ? cleanText(v, 5000) : v
        fields.push({ k, v: value })
        if (value === null || value === '') missing.push(k)
      }
      out.push(finalize('json', { fields }, [], missing, Math.max(1, fields.length), mask))
    }
    return out
  }

  const html = input.html
  if (!html) return out

  if (inc.has('text')) {
    for (const t of html.text) {
      const text = cleanText(t.text, 10_000)
      const issues = t.text.length >= 10_000 ? ['truncated'] : []
      out.push(finalize('text', { tag: t.tag, text }, issues, text ? [] : ['text'], 1, mask))
    }
  }

  if (inc.has('links')) {
    for (const l of html.links) {
      // The #fragment is kept: "#section" anchors are listed as sections of their page.
      const href = cleanUrl(l.href, input.pageUrl, { keepHash: true })
      const text = cleanText(l.text, 500)
      const issues: string[] = []
      if (!href) issues.push(/^(mailto|tel):/i.test(l.href) ? 'non_http_link' : 'invalid_href')
      const missing = text ? [] : ['text']
      let internal = false
      try {
        internal = !!href && (input.isInternal ? input.isInternal(new URL(href)) : new URL(href).origin === input.origin)
      } catch {
        internal = false
      }
      out.push(finalize('link', { text, href: href ?? l.href.slice(0, 2000), internal, rel: l.rel, kind: l.kind ?? 'link' }, issues, missing, 2, mask))
    }
  }

  if (inc.has('images')) {
    for (const img of html.images) {
      const issues: string[] = []
      let src = img.src
      if (src.startsWith('data:')) {
        src = '[inline data]'
        issues.push('inline_data')
      }
      const abs = src === '[inline data]' ? src : cleanUrl(src, input.pageUrl) ?? src
      const alt = cleanText(img.alt, 1000)
      out.push(finalize('image', { alt, src: abs }, issues, alt ? [] : ['alt'], 2, mask))
    }
  }

  if (inc.has('tables')) {
    for (const t of html.tables) out.push(processTable(t, mask))
  }

  return out
}
