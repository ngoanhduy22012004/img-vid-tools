// Server only. Headless Chromium with network egress locked down (Fetch & Browser Isolation).
// The browser itself cannot resolve or connect to anything (--host-resolver-rules maps every
// host to NOTFOUND). Every request is intercepted by context.route and performed by
// pinnedRequest, which validates scheme, scope and destination IP, then fulfilled back.
import { chromium, type Browser, type BrowserContext, type Route, type Request } from 'playwright'
import { BROWSER, CRAWLER_USER_AGENT, FETCH } from '../config'
import { pinnedFetchFollow, pinnedRequest, TooLargeError } from '../security/pinnedFetch'
import { GuardError, inScope, parseHttpUrl, type Scope } from '../security/urlGuard'

declare global {
  var _crawlBrowser: Promise<Browser> | undefined
}

const LAUNCH_ARGS = [
  '--host-resolver-rules=MAP * ~NOTFOUND',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--webrtc-ip-handling-policy=disable_non_proxied_udp',
  `--js-flags=--max-old-space-size=${BROWSER.jsHeapMb}`,
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-default-apps',
  '--disable-sync',
  '--disable-domain-reliability',
  '--disable-client-side-phishing-detection',
  '--disable-features=NetworkPrediction,InterestFeedContentSuggestions,MediaRouter,OptimizationHints,Translate',
  '--dns-prefetch-disable',
  '--no-first-run',
  '--no-default-browser-check',
  '--mute-audio',
  '--disable-dev-shm-usage',
]

export async function getBrowser(): Promise<Browser> {
  if (global._crawlBrowser) {
    const b = await global._crawlBrowser.catch(() => null)
    if (b && b.isConnected()) return b
  }
  global._crawlBrowser = chromium.launch({ headless: true, args: LAUNCH_ARGS }).then(b => {
    b.on('disconnected', () => {
      global._crawlBrowser = undefined
    })
    return b
  })
  return global._crawlBrowser
}

/** @public Not called yet: intended for graceful worker shutdown (see knip.json). */
export async function closeBrowser(): Promise<void> {
  const p = global._crawlBrowser
  global._crawlBrowser = undefined
  if (p) await (await p.catch(() => null))?.close().catch(() => undefined)
}

/** Main-document exchange captured by the router (used for JSON detection + status). */
export interface MainResponse {
  url: string
  status: number
  headers: Record<string, string>
  body: Buffer
  elapsedMs: number
}

export interface PageNetState {
  main: MainResponse | null
  /**
   * Main-frame redirect target. Chromium does not route a redirected request through
   * context.route again, so redirects are never handed to the browser: the navigation is
   * aborted and fetchPage validates and navigates to this URL itself.
   */
  redirectTo: string | null
  /** Set when a guard check blocked the main navigation (redirect to internal host, etc.). */
  securityViolation: string | null
  outOfScopeNavigation: string | null
  blockedSubresources: number
  subresources: number
  totalBytes: number
  tooLarge: boolean
}

export function newNetState(): PageNetState {
  return { main: null, redirectTo: null, securityViolation: null, outOfScopeNavigation: null, blockedSubresources: 0, subresources: 0, totalBytes: 0, tooLarge: false }
}

export interface IsolatedContext {
  context: BrowserContext
  /** Network state for the page currently being crawled (one page at a time per context). */
  net: PageNetState
  resetNet(): void
  close(): Promise<void>
}

const ALLOWED_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])
const MAX_PAGE_TOTAL_BYTES = FETCH.maxResponseBytes * 3

/** Fresh, isolated context per job: no downloads, no service workers, no stored state. */
export async function newIsolatedContext(scope: Scope, pageTimeoutMs: number): Promise<IsolatedContext> {
  const browser = await getBrowser()
  const context = await browser.newContext({
    userAgent: CRAWLER_USER_AGENT,
    acceptDownloads: false,
    serviceWorkers: 'block',
    permissions: [],
    viewport: BROWSER.viewport,
    javaScriptEnabled: true,
    bypassCSP: false,
    ignoreHTTPSErrors: false,
    locale: 'en-US',
    geolocation: undefined,
  })
  context.setDefaultNavigationTimeout(pageTimeoutMs)
  context.setDefaultTimeout(pageTimeoutMs)

  const holder: IsolatedContext = {
    context,
    net: newNetState(),
    resetNet() {
      holder.net = newNetState()
    },
    async close() {
      await context.close().catch(() => undefined)
    },
  }

  await context.routeWebSocket(/.*/, ws => ws.close({ code: 1008, reason: 'blocked by crawler policy' }))
  await context.route('**/*', (route, request) => handleRoute(route, request, holder, scope, pageTimeoutMs))
  return holder
}

async function handleRoute(route: Route, request: Request, holder: IsolatedContext, scope: Scope, timeoutMs: number) {
  const net = holder.net
  const rawUrl = request.url()
  const isMainNav = request.isNavigationRequest() && request.frame().parentFrame() === null
  const type = request.resourceType()

  try {
    if (rawUrl.startsWith('data:') || rawUrl.startsWith('blob:')) return await route.continue()

    // Validates scheme, credentials, host name and literal IPs. DNS is validated in pinnedRequest.
    const url = parseHttpUrl(rawUrl)

    if (request.isNavigationRequest()) {
      // Navigation (main frame and iframes) is restricted to the job's authorized origin.
      if (!inScope(url, scope)) {
        if (isMainNav) net.outOfScopeNavigation = url.href
        return await route.abort('blockedbyclient')
      }
      if (!isMainNav) return await route.abort('blockedbyclient') // no iframes
    } else {
      if (FETCH.blockedResourceTypes.includes(type)) return await route.abort('blockedbyclient')
      net.subresources++
      if (net.subresources > FETCH.maxSubresourcesPerPage) return await route.abort('blockedbyclient')
    }

    const method = request.method().toUpperCase()
    const sameOriginApi = (type === 'xhr' || type === 'fetch') && inScope(url, scope)
    if (!ALLOWED_METHODS.has(method) && !(method === 'POST' && sameOriginApi)) {
      return await route.abort('blockedbyclient')
    }

    if (net.totalBytes > MAX_PAGE_TOTAL_BYTES) {
      net.tooLarge = true
      return await route.abort('blockedbyclient')
    }

    const reqOpts = {
      method,
      headers: request.headers(),
      body: method === 'POST' ? request.postDataBuffer() : null,
      maxBytes: isMainNav ? FETCH.maxResponseBytes : FETCH.maxSubresourceBytes,
      timeoutMs,
    }
    // Main frame: single hop; a redirect is validated and re-navigated by fetchPage.
    // Subresources: redirects followed server-side, every hop re-validated (scheme, host, IP).
    const res = isMainNav
      ? await pinnedRequest(url.href, reqOpts)
      : await pinnedFetchFollow(url.href, { ...reqOpts, maxRedirects: FETCH.maxRedirects })
    net.totalBytes += res.body.length

    if (isMainNav && res.status >= 300 && res.status < 400 && res.headers.location) {
      net.redirectTo = parseHttpUrl(res.headers.location, url).href
      return await route.abort('aborted')
    }
    if (isMainNav) net.main = { url: res.url, status: res.status, headers: res.headers, body: res.body, elapsedMs: res.elapsedMs }

    const headers = { ...res.headers }
    delete headers.location
    await route.fulfill({ status: res.status >= 300 && res.status < 400 ? 502 : res.status, headers, body: res.body })
  } catch (err) {
    if (err instanceof GuardError) {
      if (isMainNav) net.securityViolation = `${err.code}: ${err.message}`
      else net.blockedSubresources++
    } else if (err instanceof TooLargeError && isMainNav) {
      net.tooLarge = true
    }
    await route.abort(err instanceof GuardError ? 'blockedbyclient' : 'failed').catch(() => undefined)
  }
}
