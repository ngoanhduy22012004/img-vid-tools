// Pure helpers for the "All URLs" sheet: why each URL found during a crawl was (or was not)
// crawled. Non-public and out-of-scope URLs are listed with a reason, never fetched.
import { FRONTIER } from '../config'
import { normalizeUrl } from '../frontier/normalize'
import { inScope, parseHttpUrl, type Scope } from '../security/urlGuard'

export type UrlCrawlStatus = 'Crawled' | 'Not crawled' | 'Queued'

/** What the crawl frontier knows about a URL (if it was ever queued or recorded). */
export interface FrontierFact {
  state: string
  outcome?: string
  lastError?: string
  httpStatus?: number
}

export interface UrlContext {
  scope: Scope
  /** Both http and https allowed → frontier keys ignore the scheme. */
  ignoreScheme: boolean
  /** Hosts excluded during the run → reason. */
  excludedHosts: Map<string, string>
  /** The job can still crawl queued URLs. */
  jobActive: boolean
}

export interface UrlVerdict {
  status: UrlCrawlStatus
  reason: string
  inScope: boolean
}

const EMBED_KINDS = new Set(['iframe', 'frame', 'embed', 'object'])

/** Frontier dedupe key of a URL (fragment dropped), or null when it is not an http(s) URL. */
export function frontierKeyOf(href: string, ignoreScheme: boolean): string | null {
  try {
    const u = new URL(href)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    return normalizeUrl(u, { ignoreScheme })
  } catch {
    return null
  }
}

const notCrawled = (reason: string, scoped = false): UrlVerdict => ({ status: 'Not crawled', reason, inScope: scoped })

export function classifyUrl(href: string, kind: string, fact: FrontierFact | undefined, ctx: UrlContext): UrlVerdict {
  let u: URL
  try {
    u = new URL(href)
  } catch {
    return notCrawled('Not a valid URL')
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    if (u.protocol === 'mailto:') return notCrawled('Email address (mailto:) — not a web page')
    if (u.protocol === 'tel:') return notCrawled('Phone number (tel:) — not a web page')
    return notCrawled(`Not a web address (${u.protocol})`)
  }

  let scoped: boolean
  try {
    parseHttpUrl(u.href)
    scoped = inScope(u, ctx.scope)
  } catch (err) {
    return notCrawled(`Blocked by the security guard: ${(err as Error).message}`)
  }
  const section = u.hash.length > 1 ? u.hash : ''

  if (fact) {
    switch (fact.state) {
      case 'done':
        return {
          status: 'Crawled',
          inScope: scoped,
          reason: section
            ? `Section ${section} of a crawled page`
            : fact.outcome === 'unchanged' ? 'Public page (unchanged since the previous run)' : `Public page${fact.httpStatus ? ` (HTTP ${fact.httpStatus})` : ''}`,
        }
      case 'pending':
      case 'inflight':
        return ctx.jobActive
          ? { status: 'Queued', reason: 'Waiting to be crawled', inScope: scoped }
          : notCrawled('Page or time limit reached before this URL', scoped)
      case 'skipped':
        if (fact.outcome === 'robots_disallowed') return notCrawled('Disallowed by robots.txt', scoped)
        if (fact.outcome === 'host_excluded') return notCrawled(`Host excluded: ${fact.lastError ?? 'see the log'}`, scoped)
        if (fact.outcome === 'duplicate') return notCrawled('Same page as another crawled URL (redirect)', scoped)
        if (fact.outcome === 'out_of_scope') return notCrawled('Redirects outside the crawl scope', scoped)
        return notCrawled(fact.lastError || 'Skipped', scoped)
      case 'failed':
        if (fact.outcome === 'restricted') {
          return notCrawled(`Non-public: ${fact.lastError || 'login or access restriction'} — not bypassed`, scoped)
        }
        if (fact.outcome === 'out_of_scope') return notCrawled('Redirects outside the crawl scope', scoped)
        return notCrawled(`Failed: ${fact.lastError || (fact.httpStatus ? `HTTP ${fact.httpStatus}` : 'error')}`, scoped)
    }
  }

  if (EMBED_KINDS.has(kind)) return notCrawled(`Embedded ${kind} (e.g. a third-party form) — listed only, never opened`, scoped)
  if (kind === 'form') return notCrawled('Form target — forms are never submitted', scoped)

  if (!scoped) {
    if (inScope(u, { ...ctx.scope, schemes: ['https', 'http'] })) return notCrawled(`Protocol ${u.protocol.slice(0, -1)} not selected for this crawl`)
    if (ctx.scope.pathPrefix && inScope(u, { ...ctx.scope, pathPrefix: undefined })) return notCrawled('Outside the path limit')
    return notCrawled('Other site — outside the crawl scope')
  }
  const excluded = ctx.excludedHosts.get(u.host.toLowerCase())
  if (excluded) return notCrawled(`Host excluded: ${excluded}`, true)
  if (FRONTIER.binaryExtensions.test(u.pathname)) return notCrawled('File (PDF, image, archive…) — listed, not downloaded', true)
  return notCrawled('Not queued (link depth, page-count or URL-pattern limits)', true)
}
