// Pure export sanitizers (Export Safety guardrails).
import { EXPORT } from '../config'

const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g
const FORMULA_START = /^[=+\-@\t\r]/

/** Make a value safe for a spreadsheet cell: no formulas, no control chars, bounded length. */
export function sanitizeCell(v: unknown): string | number | boolean | Date | null {
  if (v === null || v === undefined) return null
  if (typeof v === 'number') return Number.isFinite(v) ? v : String(v)
  if (typeof v === 'boolean' || v instanceof Date) return v
  let s = typeof v === 'string' ? v : JSON.stringify(v)
  s = s.replace(CONTROL, ' ')
  if (FORMULA_START.test(s)) s = `'${s}`
  if (s.length > EXPORT.maxCellChars) s = s.slice(0, EXPORT.maxCellChars - 1) + '…'
  return s
}

/** Numeric/date-looking strings become typed values (table cells, JSON values). */
export function coerceCell(v: unknown): unknown {
  if (typeof v !== 'string') return v
  const t = v.trim()
  if (/^-?\d{1,15}(\.\d+)?$/.test(t) && !/^0\d/.test(t)) return Number(t)
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) return Number(t.replace(/,/g, ''))
  return v
}

const INVALID_SHEET_CHARS = /[\\/?*[\]:]/g

/** Excel worksheet names: ≤31 chars, no []:*?/\, not blank, unique (case-insensitive). */
export function uniqueSheetName(raw: string, used: Set<string>): string {
  let base = raw.replace(INVALID_SHEET_CHARS, ' ').replace(/^'+|'+$/g, '').replace(/\s+/g, ' ').trim() || 'Sheet'
  if (base.toLowerCase() === 'history') base = 'History data'
  base = base.slice(0, 31)
  let name = base
  let n = 2
  while (used.has(name.toLowerCase())) {
    const suffix = ` (${n++})`
    name = base.slice(0, 31 - suffix.length) + suffix
  }
  used.add(name.toLowerCase())
  return name
}

/** Unique, non-empty column labels. */
export function uniqueHeaders(headers: string[]): string[] {
  const seen = new Map<string, number>()
  return headers.map((h, i) => {
    const base = (h || `Column ${i + 1}`).slice(0, 200)
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return n === 0 ? base : `${base} (${n + 1})`
  })
}
