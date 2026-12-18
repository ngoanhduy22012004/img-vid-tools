// Pure PII detection + masking (Principle 2.7 — minimize personal data).
import { PII } from '../config'

export type PiiKind = (typeof PII.detectors)[number]

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi
const PHONE = /(?<![\w+])(?:\+\d{1,3}[\s.-]?)?(?:\(\d{1,4}\)[\s.-]?)?\d{2,4}[\s.-]\d{3,4}[\s.-]?\d{3,4}(?![\w])/g
const CARD = /(?<!\d)(?:\d[ -]?){12,18}\d(?!\d)/g
const IBAN = /\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?\b/g

function luhn(digits: string): boolean {
  let sum = 0
  let alt = false
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48
    if (alt) {
      n *= 2
      if (n > 9) n -= 9
    }
    sum += n
    alt = !alt
  }
  return sum % 10 === 0
}

function ibanValid(raw: string): boolean {
  const s = raw.replace(/\s+/g, '').toUpperCase()
  if (s.length < 15 || s.length > 34) return false
  const moved = s.slice(4) + s.slice(0, 4)
  let rem = 0
  for (const ch of moved) {
    const v = /[A-Z]/.test(ch) ? String(ch.charCodeAt(0) - 55) : ch
    for (const d of v) rem = (rem * 10 + Number(d)) % 97
  }
  return rem === 1
}

function maskEmail(m: string): string {
  const [local, domain] = m.split('@')
  return `${local.slice(0, 1)}***@${domain}`
}

function keepLast(m: string, n: number): string {
  let digitsSeen = 0
  const total = m.replace(/\D/g, '').length
  return m.replace(/\d/g, d => (++digitsSeen > total - n ? d : '•'))
}

export interface MaskResult {
  value: string
  found: Set<PiiKind>
}

export function maskString(input: string, enabled: readonly PiiKind[] = PII.detectors): MaskResult {
  const found = new Set<PiiKind>()
  let value = input
  if (enabled.includes('email')) {
    value = value.replace(EMAIL, m => {
      found.add('email')
      return maskEmail(m)
    })
  }
  if (enabled.includes('iban')) {
    value = value.replace(IBAN, m => {
      if (!ibanValid(m)) return m
      found.add('iban')
      const s = m.replace(/\s+/g, '')
      return `${s.slice(0, 4)}${'•'.repeat(Math.max(0, s.length - 8))}${s.slice(-4)}`
    })
  }
  if (enabled.includes('card')) {
    value = value.replace(CARD, m => {
      const digits = m.replace(/\D/g, '')
      if (digits.length < 13 || digits.length > 19 || !luhn(digits)) return m
      found.add('card')
      return keepLast(m, 4)
    })
  }
  if (enabled.includes('phone')) {
    value = value.replace(PHONE, m => {
      const digits = m.replace(/\D/g, '')
      if (digits.length < 9 || digits.length > 15) return m
      found.add('phone')
      return keepLast(m, 2)
    })
  }
  return { value, found }
}

/** Mask every string inside a record (recursively). mailto:/tel: links are masked as a whole. */
export function maskRecord<T>(data: T, enabled: readonly PiiKind[] = PII.detectors): { data: T; found: PiiKind[] } {
  const found = new Set<PiiKind>()
  const visit = (v: unknown): unknown => {
    if (typeof v === 'string') {
      if (/^mailto:/i.test(v)) {
        found.add('email')
        return 'mailto:' + maskString(v.slice(7), ['email']).value
      }
      if (/^tel:/i.test(v)) {
        found.add('phone')
        return 'tel:' + keepLast(v.slice(4), 2)
      }
      const r = maskString(v, enabled)
      r.found.forEach(k => found.add(k))
      return r.value
    }
    if (Array.isArray(v)) return v.map(visit)
    if (v && typeof v === 'object') {
      return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, visit(x)]))
    }
    return v
  }
  return { data: visit(data) as T, found: Array.from(found) }
}
