// Pure helpers: URL normalization + crawler-trap detection (URL Scope guardrails).
import { FRONTIER } from '../config'

/**
 * Canonical form used for dedupe: lowercase host, no hash, sorted query, no tracking params.
 * With `ignoreScheme` (both http and https allowed) the key is "//host/path…", so the http and
 * https versions of a page are crawled once.
 */
export function normalizeUrl(input: URL, opts: { ignoreScheme?: boolean } = {}): string {
  const url = new URL(input.href)
  url.hash = ''
  const kept: [string, string][] = []
  url.searchParams.forEach((value, key) => {
    if (!FRONTIER.stripParams.some(re => re.test(key))) kept.push([key, value])
  })
  kept.sort(([a, av], [b, bv]) => (a === b ? av.localeCompare(bv) : a.localeCompare(b)))
  url.search = ''
  for (const [k, v] of kept) url.searchParams.append(k, v)
  let path = url.pathname.replace(/\/{2,}/g, '/')
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1)
  url.pathname = path
  return opts.ignoreScheme ? url.href.replace(/^https?:/, '') : url.href
}

const DATE_SEGMENT = /(?<=^|[/_-])(?:19|20)\d{2}[-_/]?(?:0?[1-9]|1[0-2])(?:[-_/]?(?:0?[1-9]|[12]\d|3[01]))?(?=$|[/_.-])/g
const DATE_VALUE = /^(?:19|20)\d{2}[-_/]?(?:0?[1-9]|1[0-2])(?:[-_/]?(?:0?[1-9]|[12]\d|3[01]))?$/
const DATE_PARAMS =/^(date|day|month|year|week|from|to|start|end|cal|calendar)$/i

function datePatternKey(url: URL): string | null {
  let hit = false
  const path = url.pathname.replace(DATE_SEGMENT, () => {
    hit = true
    return '{date}'
  }).replace(/\/(?:19|20)\d{2}\/(?:0?[1-9]|1[0-2])(?=\/|$)/g, () => {
    hit = true
    return '/{date}'
  })
  const params: string[] = []
  url.searchParams.forEach((v, k) => {
    if (DATE_PARAMS.test(k) || DATE_VALUE.test(v)) {
      hit = true
      params.push(`${k}={date}`)
    }
  })
  return hit ? `${path}?${params.sort().join('&')}` : null
}

export type TrapReason = 'binary' | 'too_long' | 'segment_repetition' | 'query_variants' | 'date_pattern' | 'too_many_hosts'

/**
 * Tracks what the frontier has accepted so far and rejects URLs that look like
 * infinite spaces (calendars, query permutations, repeating paths).
 * Rebuilt from persisted frontier entries when a job resumes.
 */
export class TrapTracker {
  private queryVariants = new Map<string, Set<string>>()
  private datePatterns = new Map<string, number>()
  private hosts = new Set<string>()

  /** @param maxHosts distinct hosts allowed (whole-domain crawls); counters are kept per host. */
  constructor(private maxHosts = Infinity) {}

  get hostCount(): number {
    return this.hosts.size
  }

  check(url: URL): TrapReason | null {
    const host = url.hostname.toLowerCase()
    if (!this.hosts.has(host) && this.hosts.size >= this.maxHosts) return 'too_many_hosts'
    if (url.href.length > FRONTIER.maxUrlLength) return 'too_long'
    if (FRONTIER.binaryExtensions.test(url.pathname)) return 'binary'

    const segments = url.pathname.split('/').filter(Boolean)
    const counts = new Map<string, number>()
    for (const s of segments) {
      const n = (counts.get(s) ?? 0) + 1
      if (n > FRONTIER.maxSegmentRepetition) return 'segment_repetition'
      counts.set(s, n)
    }

    if (url.search) {
      const variants = this.queryVariants.get(host + url.pathname)
      if (variants && !variants.has(url.search) && variants.size >= FRONTIER.maxQueryVariantsPerPath) return 'query_variants'
    }

    const dateKey = datePatternKey(url)
    if (dateKey && (this.datePatterns.get(host + dateKey) ?? 0) >= FRONTIER.maxPerDatePattern) return 'date_pattern'
    return null
  }

  /** Record an accepted URL. Call only after check() returned null. */
  accept(url: URL): void {
    const host = url.hostname.toLowerCase()
    this.hosts.add(host)
    if (url.search) {
      const key = host + url.pathname
      const set = this.queryVariants.get(key) ?? new Set<string>()
      set.add(url.search)
      this.queryVariants.set(key, set)
    }
    const dateKey = datePatternKey(url)
    if (dateKey) this.datePatterns.set(host + dateKey, (this.datePatterns.get(host + dateKey) ?? 0) + 1)
  }
}
