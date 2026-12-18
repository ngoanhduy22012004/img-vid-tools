// Server only. Centralized URL + destination guard (Principle 2.7, SSRF protection).
// Every URL the crawler touches — user input, frontier entries, redirects, browser
// subresources — goes through these checks.
import { promises as dns } from 'node:dns'
import ipaddr from 'ipaddr.js'
import { parse as parseDomain } from 'tldts'
import type { CrawlOptions, ScopeMode, UrlScheme } from '@/types/crawl'
import { FRONTIER } from '../config'

export class GuardError extends Error {
  constructor(public code: string, message: string) {
    super(message)
    this.name = 'GuardError'
  }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  'instance-data.ec2.internal',
  'kubernetes.default',
  'kubernetes.default.svc',
])
const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.intranet', '.lan', '.home.arpa', '.corp', '.svc', '.cluster.local']

/** Parse and validate a user/page supplied URL. Only http(s), no credentials, bounded length. */
export function parseHttpUrl(raw: string, base?: string | URL): URL {
  if (typeof raw !== 'string' || raw.length === 0) throw new GuardError('invalid_url', 'URL is empty')
  if (raw.length > FRONTIER.maxUrlLength) throw new GuardError('url_too_long', 'URL is too long')
  let url: URL
  try {
    url = base ? new URL(raw, base) : new URL(raw)
  } catch {
    throw new GuardError('invalid_url', 'URL is not valid')
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new GuardError('scheme_blocked', 'Only http and https URLs are allowed')
  }
  if (url.username || url.password) {
    throw new GuardError('credentials_blocked', 'URLs with embedded credentials are not allowed')
  }
  if (url.href.length > FRONTIER.maxUrlLength) throw new GuardError('url_too_long', 'URL is too long')
  checkHostname(url.hostname)
  return url
}

function stripBrackets(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host
}

function checkHostname(hostname: string): void {
  const host = stripBrackets(hostname.toLowerCase()).replace(/\.$/, '')
  if (!host) throw new GuardError('invalid_host', 'URL has no host')
  if (ipaddr.isValid(host)) {
    assertPublicIp(host)
    return
  }
  if (BLOCKED_HOSTNAMES.has(host) || BLOCKED_SUFFIXES.some(s => host.endsWith(s))) {
    throw new GuardError('host_blocked', 'This host is not allowed')
  }
  // Single-label names resolve via local search domains → internal hosts.
  if (!host.includes('.')) throw new GuardError('host_blocked', 'This host is not allowed')
}

/**
 * Classify an IP after normalizing every representation (IPv4-mapped IPv6, etc.).
 * Only globally routable unicast addresses are allowed.
 */
export function classifyIp(raw: string): { ok: boolean; normalized: string; range: string } {
  let addr: ipaddr.IPv4 | ipaddr.IPv6
  try {
    // process() converts IPv4-mapped IPv6 (::ffff:a.b.c.d) to plain IPv4.
    addr = ipaddr.process(stripBrackets(raw))
  } catch {
    return { ok: false, normalized: raw, range: 'invalid' }
  }
  const range = addr.range()
  if (addr.kind() === 'ipv6') {
    const v6 = addr as ipaddr.IPv6
    // Embedded-IPv4 transition ranges (NAT64, 6to4, Teredo, SIIT) are rejected outright.
    if (range !== 'unicast') return { ok: false, normalized: v6.toNormalizedString(), range }
    // Strict: only the global unicast block 2000::/3.
    if ((v6.parts[0] & 0xe000) !== 0x2000) return { ok: false, normalized: v6.toNormalizedString(), range: 'non-global' }
    return { ok: true, normalized: v6.toNormalizedString(), range }
  }
  return { ok: range === 'unicast', normalized: addr.toString(), range }
}

export function assertPublicIp(ip: string): string {
  const c = classifyIp(ip)
  if (!c.ok) throw new GuardError('ip_blocked', `Destination address is not allowed (${c.range})`)
  return c.normalized
}

/**
 * Resolve a hostname and validate every returned address. Returns the validated addresses.
 * Callers that open connections must connect to one of these (see pinnedFetch), never re-resolve.
 */
export async function resolvePublic(hostname: string): Promise<{ address: string; family: 4 | 6 }[]> {
  const host = stripBrackets(hostname.toLowerCase()).replace(/\.$/, '')
  checkHostname(host)
  if (ipaddr.isValid(host)) {
    const normalized = assertPublicIp(host)
    return [{ address: normalized, family: normalized.includes(':') ? 6 : 4 }]
  }
  let results: { address: string; family: number }[]
  try {
    results = await dns.lookup(host, { all: true, verbatim: true })
  } catch {
    throw new GuardError('dns_failed', 'Host name could not be resolved')
  }
  if (results.length === 0) throw new GuardError('dns_failed', 'Host name could not be resolved')
  // If ANY address is internal, refuse the host: split-horizon / rebinding defence.
  return results.map(r => ({ address: assertPublicIp(r.address), family: r.family === 6 ? 6 : 4 }))
}

/**
 * Full check for a URL that is about to be fetched.
 * @public Not called yet: callers use parseHttpUrl + resolvePublic directly (see knip.json).
 */
export async function assertFetchable(raw: string | URL): Promise<URL> {
  const url = typeof raw === 'string' ? parseHttpUrl(raw) : parseHttpUrl(raw.href)
  await resolvePublic(url.hostname)
  return url
}

export interface Scope {
  mode: ScopeMode
  /** Start origin (scheme + host + port). */
  origin: string
  /** Start hostname, lowercase, without port. */
  host: string
  /** Domain mode: the domain whose host and subdomains are in scope. Site mode: same as host. */
  domain: string
  schemes: UrlScheme[]
  /** Start URL port ('' = default port). */
  port: string
  /** Site mode only. */
  pathPrefix?: string
}

const cleanHost = (h: string) => stripBrackets(h.toLowerCase()).replace(/\.$/, '')
const schemeOf = (u: URL) => u.protocol.slice(0, -1) as UrlScheme

/**
 * Site mode: the start host only. Domain mode: `domain` and any subdomain (whole labels:
 * "evilexample.com" and "example.com.evil.com" are out). Both: allowed schemes only, default
 * port or the start port, plus the optional path prefix in site mode.
 */
export function inScope(url: URL, scope: Scope): boolean {
  if (!scope.schemes.includes(schemeOf(url))) return false
  if (url.port !== '' && url.port !== scope.port) return false
  const host = cleanHost(url.hostname)
  if (scope.mode === 'domain') {
    return host === scope.domain || host.endsWith(`.${scope.domain}`)
  }
  if (host !== scope.host) return false
  if (scope.pathPrefix && !url.pathname.startsWith(scope.pathPrefix)) return false
  return true
}

/** Scope of a job. Jobs created before scope options existed read as site mode on their origin's scheme. */
export function scopeFromJob(job: { origin: string; pathPrefix?: string | null; options: Partial<CrawlOptions> }): Scope {
  const start = new URL(job.origin)
  const host = cleanHost(start.hostname)
  const mode: ScopeMode = job.options.scopeMode === 'domain' && job.options.domain ? 'domain' : 'site'
  const schemes = job.options.schemes?.length ? job.options.schemes : [schemeOf(start)]
  return {
    mode,
    origin: start.origin,
    host,
    domain: mode === 'domain' ? job.options.domain!.toLowerCase() : host,
    schemes,
    port: start.port,
    pathPrefix: mode === 'site' ? job.pathPrefix || undefined : undefined,
  }
}

/** Site-mode scope for an origin (discovery, before options exist). */
export function siteScope(origin: string, pathPrefix?: string): Scope {
  return scopeFromJob({ origin, pathPrefix, options: {} })
}

/** "example.com" or "www.example.com/x" → "https://example.com/…" (scheme defaults to https). */
export function withDefaultScheme(raw: string): string {
  const v = raw.trim()
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(v) ? v : `https://${v.replace(/^\/+/, '')}`
}

/** Registrable domain of a host (www.example.co.uk → example.co.uk); the host itself if none. */
export function suggestDomain(hostname: string): string {
  const host = cleanHost(hostname)
  return parseDomain(host, { allowPrivateDomains: true }).domain ?? host
}

/**
 * Validates a whole-domain scope: a real host name at or below a registrable domain (never a
 * public suffix such as "com", "co.uk" or "github.io") that contains the start host.
 */
export function validateDomain(raw: string, startHost: string): string {
  const domain = cleanHost(raw.trim()).replace(/^\*\./, '')
  if (!/^[a-z0-9.-]+$/.test(domain) || domain.includes('..') || ipaddr.isValid(domain)) {
    throw new GuardError('invalid_domain', 'Enter a domain name such as example.com')
  }
  checkHostname(domain)
  if (!parseDomain(domain, { allowPrivateDomains: true }).domain) {
    throw new GuardError('public_suffix', `"${domain}" is a public suffix shared by many owners — enter a specific domain`)
  }
  const host = cleanHost(startHost)
  if (host !== domain && !host.endsWith(`.${domain}`)) {
    throw new GuardError('domain_mismatch', `The start URL (${host}) is not part of ${domain}`)
  }
  return domain
}
