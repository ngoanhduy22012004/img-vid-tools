// Server only. Pre-crawl site analysis (Crawling Flow 1.1). Crawling may not start without
// a successful report; blocked/unverified verdicts disable Start.
import type { DiscoveryReport } from '@/types/crawl'
import { POLICY_VERSION, DEFAULT_OPTIONS } from '../config'
import { acquireSlot, releaseSlot } from '../control/rateLimiter'
import { newIsolatedContext } from '../fetch/browser'
import { fetchPage } from '../fetch/fetchPage'
import { contentTypeOf, isJsonType, pinnedFetchFollow } from '../security/pinnedFetch'
import { GuardError, parseHttpUrl, resolvePublic, siteScope, withDefaultScheme } from '../security/urlGuard'
import { fetchRobots, robotsBlocksCrawl } from './robots'
import { readSitemaps } from './sitemap'

function stripHtmlText(html: string): number {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim().length
}

export async function discover(rawUrl: string, pathPrefix?: string): Promise<DiscoveryReport> {
  const discoveredAt = new Date().toISOString()
  const url = parseHttpUrl(withDefaultScheme(rawUrl)) // bare "example.com" → https; GuardError → API 400
  const report: DiscoveryReport = {
    url: url.href, finalUrl: url.href, origin: url.origin, discoveredAt, policyVersion: POLICY_VERSION,
    verdict: 'ok', reasons: [], warnings: [],
    robots: { status: 'unavailable', fetchedAt: discoveredAt, startUrlAllowed: false, sitemaps: [] },
    sitemap: { found: false, urlCount: 0, sampled: false },
    rendering: 'unknown', responseKind: 'other', restrictions: [], termsLinks: [], resolvedIps: [],
  }

  try {
    report.resolvedIps = (await resolvePublic(url.hostname)).map(a => a.address)
  } catch (err) {
    report.verdict = 'blocked'
    report.reasons.push(err instanceof GuardError ? err.message : 'Host could not be validated')
    return report
  }

  // 1. Raw fetch (static HTML / JSON detection, redirects, HTTP-level restrictions).
  let rawTextLength = 0
  const slot = await acquireSlot(url.host, { minDelayMs: DEFAULT_OPTIONS.minDelayMs, concurrency: 1 })
  try {
    const raw = await pinnedFetchFollow(url.href, { timeoutMs: 20_000, headers: { accept: 'text/html,application/json;q=0.9,*/*;q=0.5' } })
    report.httpStatus = raw.status
    report.finalUrl = raw.url
    const finalOrigin = new URL(raw.url).origin
    if (finalOrigin !== url.origin) {
      report.warnings.push(`The start URL redirects to ${finalOrigin}; the crawl will be limited to that site.`)
      report.origin = finalOrigin
      report.resolvedIps = (await resolvePublic(new URL(raw.url).hostname)).map(a => a.address)
    }
    const ct = contentTypeOf(raw.headers)
    if (raw.status === 401 || raw.status === 403 || raw.status === 407 || raw.status === 451) report.restrictions.push(`HTTP ${raw.status} — access restricted`)
    else if (raw.status === 429 || raw.status === 503) {
      report.verdict = 'unverified'
      report.reasons.push(`The site is rate limiting or unavailable (HTTP ${raw.status}). Try again later.`)
    }
    else if (raw.status >= 400) report.reasons.push(`The start URL returned HTTP ${raw.status}`)
    if (isJsonType(ct)) {
      report.responseKind = 'json'
      report.rendering = 'static'
    } else if (ct === 'text/html' || ct === 'application/xhtml+xml' || !ct) {
      report.responseKind = 'html'
      rawTextLength = stripHtmlText(raw.body.toString('utf8'))
    } else {
      report.responseKind = 'other'
      report.reasons.push(`Unsupported content type: ${ct}`)
    }
  } catch (err) {
    report.verdict = err instanceof GuardError ? 'blocked' : 'unverified'
    report.reasons.push(err instanceof GuardError ? err.message : `The site could not be reached: ${(err as Error).message.slice(0, 200)}`)
    return report
  } finally {
    await releaseSlot(slot)
  }

  // 2. robots.txt (explicit status policy).
  const robots = await fetchRobots(report.origin, report.finalUrl)
  report.robots = robots.info
  const robotsBlock = robotsBlocksCrawl(robots.info)
  if (robots.info.status === 'not_found') report.warnings.push('No robots.txt published — other access restrictions still apply.')
  if (robots.info.crawlDelaySec) report.warnings.push(`robots.txt asks for ${robots.info.crawlDelaySec}s between requests; the crawler will honour it.`)

  // 3. Rendered fetch: dynamic content, restrictions, ToS links.
  if (report.responseKind === 'html' && !robotsBlock && report.restrictions.length === 0) {
    const ctx = await newIsolatedContext(siteScope(report.origin, pathPrefix), 30_000)
    const s2 = await acquireSlot(new URL(report.origin).host, { minDelayMs: DEFAULT_OPTIONS.minDelayMs, concurrency: 1 })
    try {
      const out = await fetchPage(ctx, report.finalUrl, { timeoutMs: 30_000, extraWaitMs: 1000 })
      if (out.kind === 'ok' && out.html) {
        report.rendering = out.html.textLength > Math.max(200, rawTextLength * 1.5) ? 'dynamic' : 'static'
        report.termsLinks = out.html.termsLinks
        if (out.html.signals.captcha) report.warnings.push('The page has a CAPTCHA-protected form (e.g. contact form). It is never used or submitted; the public content around it is collected.')
        if (report.rendering === 'dynamic') report.warnings.push('Content is rendered by JavaScript; pages are crawled with a headless browser.')
      } else if (out.kind === 'restricted') {
        report.restrictions.push(out.reason)
      } else if (out.kind === 'security') {
        report.verdict = 'blocked'
        report.reasons.push(`Security restriction: ${out.message}`)
      } else if (out.kind === 'out_of_scope') {
        report.warnings.push('The page redirects outside the allowed site when rendered.')
      } else {
        report.warnings.push('The page could not be rendered in the browser; results may be incomplete.')
      }
    } finally {
      await releaseSlot(s2)
      await ctx.close()
    }
  }

  // 4. Sitemap (URL discovery).
  if (!robotsBlock) {
    const candidates = robots.info.sitemaps.length ? robots.info.sitemaps : [`${report.origin}/sitemap.xml`]
    const sm = await readSitemaps(candidates, siteScope(report.origin, pathPrefix), 5000)
    report.sitemap = { found: sm.found, urlCount: sm.urls.length, sampled: sm.sampled }
  }

  // Verdict: conservative.
  if (report.verdict === 'ok') {
    if (report.restrictions.length) {
      report.verdict = 'blocked'
      report.reasons.push('Access restrictions detected (login, CAPTCHA, paywall or HTTP 401/403). The crawler does not bypass them.')
    } else if (robotsBlock) {
      report.verdict = robots.info.status === 'unavailable' ? 'unverified' : 'blocked'
      report.reasons.push(robotsBlock)
    } else if (report.reasons.length) {
      report.verdict = 'blocked'
    } else if (report.warnings.length) {
      report.verdict = 'warning'
    }
  }
  return report
}

export function discoveryAllowsStart(r: DiscoveryReport): boolean {
  return r.verdict === 'ok' || r.verdict === 'warning'
}
