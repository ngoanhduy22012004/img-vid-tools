// Server only. Fetch one page in the isolated browser and classify the outcome.
import { createHash } from 'node:crypto'
import type { IsolatedContext } from './browser'
import { extractHtml, restrictionOf, type RawHtmlExtraction } from '../extract/html'
import { contentTypeOf, isJsonType } from '../security/pinnedFetch'
import { parseRetryAfter } from '../control/rateLimiter'
import { FETCH } from '../config'

export type FetchOutcome =
  | {
      kind: 'ok'
      status: number
      finalUrl: string
      contentType: string
      elapsedMs: number
      pageKind: 'html' | 'json'
      html?: RawHtmlExtraction
      json?: unknown
      contentHash: string
      structureSignature?: string
    }
  | { kind: 'restricted'; status: number; reason: string; finalUrl?: string }
  | { kind: 'rate_limited'; status: number; retryAfterMs: number | null }
  | { kind: 'http_error'; status: number; retryable: boolean }
  | { kind: 'network_error'; message: string }
  | { kind: 'security'; message: string }
  | { kind: 'out_of_scope'; target: string }
  | { kind: 'too_large' }
  | { kind: 'not_html'; contentType: string; status: number }

const sha256 = (s: string | Buffer) => createHash('sha256').update(s).digest('hex')

export async function fetchPage(ctx: IsolatedContext, url: string, opts: { timeoutMs: number; extraWaitMs: number }): Promise<FetchOutcome> {
  const page = await ctx.context.newPage()
  const started = Date.now()
  try {
    let navError: Error | null = null
    let target = url
    let hops = 0
    // Redirects are followed here, not by Chromium: each hop is a new routed navigation,
    // so the router re-checks scope, scheme and destination IP every time.
    for (;;) {
      ctx.resetNet()
      navError = null
      try {
        await page.goto(target, { waitUntil: 'domcontentloaded', timeout: opts.timeoutMs })
      } catch (err) {
        navError = err as Error
      }
      if (!ctx.net.redirectTo || ctx.net.securityViolation || ctx.net.outOfScopeNavigation) break
      if (++hops > FETCH.maxRedirects) return { kind: 'network_error', message: 'Too many redirects' }
      target = ctx.net.redirectTo
    }
    const net = ctx.net

    if (net.securityViolation) return { kind: 'security', message: net.securityViolation }
    if (net.outOfScopeNavigation) return { kind: 'out_of_scope', target: net.outOfScopeNavigation }
    if (net.tooLarge && !net.main) return { kind: 'too_large' }
    const main = net.main
    if (!main) {
      return { kind: 'network_error', message: navError ? navError.message.split('\n')[0].slice(0, 300) : 'No response' }
    }

    const status = main.status
    const ct = contentTypeOf(main.headers)
    if (status === 429 || status === 503) {
      return { kind: 'rate_limited', status, retryAfterMs: parseRetryAfter(main.headers['retry-after']) }
    }
    if (status === 401 || status === 403 || status === 407 || status === 451) {
      return { kind: 'restricted', status, reason: `HTTP ${status}`, finalUrl: main.url }
    }
    if (status >= 500) return { kind: 'http_error', status, retryable: true }
    if (status >= 400) return { kind: 'http_error', status, retryable: status === 408 || status === 425 }

    if (isJsonType(ct)) {
      let json: unknown
      try {
        json = JSON.parse(main.body.toString('utf8'))
      } catch {
        return { kind: 'http_error', status, retryable: false }
      }
      return {
        kind: 'ok', status, finalUrl: main.url, contentType: ct, elapsedMs: Date.now() - started,
        pageKind: 'json', json, contentHash: sha256(main.body),
      }
    }
    if (ct && ct !== 'text/html' && ct !== 'application/xhtml+xml') return { kind: 'not_html', contentType: ct, status }
    if (navError) return { kind: 'network_error', message: navError.message.split('\n')[0].slice(0, 300) }

    // Let client-side rendering settle, bounded.
    await page.waitForLoadState('load', { timeout: Math.min(opts.timeoutMs, 15_000) }).catch(() => undefined)
    await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => undefined)
    if (opts.extraWaitMs > 0) await page.waitForTimeout(opts.extraWaitMs)

    const html = await extractHtml(page)
    const restriction = restrictionOf(html)
    if (restriction) return { kind: 'restricted', status, reason: restriction, finalUrl: page.url() }

    const hashBasis = JSON.stringify([html.title, html.tables, html.text, html.links.map(l => l.href), html.images.map(i => i.src)])
    return {
      kind: 'ok', status, finalUrl: page.url(), contentType: ct || 'text/html', elapsedMs: Date.now() - started,
      pageKind: 'html', html, contentHash: sha256(hashBasis), structureSignature: sha256(html.structure).slice(0, 16),
    }
  } finally {
    await page.close().catch(() => undefined)
  }
}
