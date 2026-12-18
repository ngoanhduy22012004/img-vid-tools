// Pure text cleaning / normalization helpers.

const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF\u00AD]/g
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g
const TAGS = /<\/?[a-z][^>]*>/gi

export function cleanText(input: unknown, maxLen = 32_000): string {
  if (input === null || input === undefined) return ''
  return String(input)
    .replace(ZERO_WIDTH, '')
    .replace(CONTROL, ' ')
    .replace(TAGS, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen)
}

/** Absolute http(s) URL or null. Strips the fragment. */
export function cleanUrl(input: unknown, base?: string, opts: { keepHash?: boolean } = {}): string | null {
  if (typeof input !== 'string' || !input.trim()) return null
  try {
    const url = base ? new URL(input.trim(), base) : new URL(input.trim())
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null
    if (!opts.keepHash) url.hash = ''
    return url.href
  } catch {
    return null
  }
}

/** Stable JSON for hashing (sorted keys). */
export function stableStringify(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v)
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`
  const obj = v as Record<string, unknown>
  return `{${Object.keys(obj).sort().map(k => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(',')}}`
}
