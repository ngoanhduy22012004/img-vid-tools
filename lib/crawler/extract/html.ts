// Site-agnostic HTML extractor. Runs one page.evaluate() and returns plain data.
// Site-specific extractors can be added beside this file without touching the runner.
import type { Page } from 'playwright'

export interface RawTable {
  caption: string
  rows: string[][]
  headerRows: number
}

export type LinkKind = 'link' | 'area' | 'iframe' | 'frame' | 'embed' | 'object' | 'form'

/** Link kinds the crawler may follow; the rest are recorded only. */
export const FOLLOWABLE_LINK_KINDS: ReadonlySet<string> = new Set(['link', 'area'])

export interface RawHtmlExtraction {
  title: string
  meta: { description: string; canonical: string; lang: string }
  tables: RawTable[]
  text: { tag: string; text: string }[]
  /**
   * Every URL reference on the page. kind 'link'/'area' are followed by the crawler (when in scope);
   * 'iframe' | 'frame' | 'embed' | 'object' | 'form' are only listed — never opened or submitted.
   * Older raw pages have no kind (= 'link').
   */
  links: { text: string; href: string; rel: string; kind?: LinkKind }[]
  images: { alt: string; src: string }[]
  termsLinks: { text: string; href: string }[]
  structure: string
  textLength: number
  signals: {
    passwordInput: boolean
    /** A CAPTCHA widget is present (often just protecting a form on a normal page). */
    captcha: boolean
    /** A bot-challenge interstitial (e.g. Cloudflare "Just a moment") replaces the page. */
    challenge?: boolean
    challengeTitle: boolean
    paywall: boolean
  }
}

export const EXTRACT_LIMITS = {
  tables: 50,
  rowsPerTable: 5000,
  cellChars: 5000,
  textBlocks: 5000,
  textChars: 10000,
  links: 5000,
  images: 2000,
}

/** Executed inside the page. Must be self-contained (no closures over Node values). */
function extractInPage(limits: typeof EXTRACT_LIMITS): RawHtmlExtraction {
  const clip = (s: string | null | undefined, n: number) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, n)
  const doc = document

  const tables: RawTable[] = []
  for (const table of Array.from(doc.querySelectorAll('table')).slice(0, limits.tables)) {
    // Skip layout tables nested inside other tables' cells only when they have no cells of their own.
    const rows: string[][] = []
    let headerRows = 0
    for (const tr of Array.from(table.querySelectorAll(':scope > thead > tr, :scope > tbody > tr, :scope > tfoot > tr, :scope > tr')).slice(0, limits.rowsPerTable)) {
      const cells = Array.from(tr.children).filter(c => c.tagName === 'TD' || c.tagName === 'TH')
      if (cells.length === 0) continue
      const isHeader = cells.every(c => c.tagName === 'TH') || tr.parentElement?.tagName === 'THEAD'
      if (isHeader && rows.length === headerRows) headerRows++
      rows.push(cells.map(c => clip((c as HTMLElement).innerText, limits.cellChars)))
    }
    if (rows.length) tables.push({ caption: clip(table.querySelector('caption')?.textContent, 500), rows, headerRows })
  }

  // Text in document order: whole block elements (headings, paragraphs, list items…) plus the
  // text sitting directly inside generic containers (div/span/…), so content that isn't wrapped
  // in <p> is not missed. Anything inside a captured block is not captured twice.
  const text: { tag: string; text: string }[] = []
  const BLOCK = new Set(['H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'P', 'LI', 'BLOCKQUOTE', 'DT', 'DD', 'FIGCAPTION', 'PRE'])
  const GENERIC = new Set(['DIV', 'SPAN', 'SECTION', 'ARTICLE', 'SMALL', 'STRONG', 'EM', 'B', 'I', 'CITE', 'TIME', 'LABEL', 'ADDRESS', 'MAIN', 'HEADER', 'ASIDE'])
  const SKIP = 'script,style,noscript,template,nav,footer,table,svg,a,button,select,option,textarea'
  const captured = new WeakSet<Element>()
  const insideCaptured = (el: Element) => {
    for (let p = el.parentElement; p && p !== doc.body; p = p.parentElement) if (captured.has(p)) return true
    return false
  }
  for (const el of Array.from(doc.body?.querySelectorAll('*') ?? [])) {
    if (text.length >= limits.textBlocks) break
    const tag = el.tagName
    if (!BLOCK.has(tag) && !GENERIC.has(tag)) continue
    if (el.closest(SKIP) || insideCaptured(el)) continue
    if (BLOCK.has(tag)) {
      captured.add(el)
      const t = clip((el as HTMLElement).innerText, limits.textChars)
      if (t) text.push({ tag: tag.toLowerCase(), text: t })
      continue
    }
    // Generic container: only its own direct text nodes.
    let own = ''
    for (const n of Array.from(el.childNodes)) if (n.nodeType === 3) own += n.textContent ?? ''
    const t = clip(own, limits.textChars)
    if (t.length >= 2 && (el as HTMLElement).offsetParent !== null) text.push({ tag: tag.toLowerCase(), text: t })
  }

  const links: { text: string; href: string; rel: string; kind: LinkKind }[] = []
  const termsLinks: { text: string; href: string }[] = []
  for (const a of Array.from(doc.querySelectorAll('a[href], area[href]')) as (HTMLAnchorElement | HTMLAreaElement)[]) {
    const raw = a.getAttribute('href') ?? ''
    // Absolute URL, #fragment kept ("#section" anchors are listed as sections of this page).
    const href = a.href || raw
    const kind: LinkKind = a.tagName === 'AREA' ? 'area' : 'link'
    const label = clip((a as HTMLElement).innerText || a.getAttribute('aria-label') || a.getAttribute('alt') || a.getAttribute('title'), 500)
    if (links.length < limits.links) links.push({ text: label, href, rel: (a.getAttribute('rel') || '').toLowerCase(), kind })
    if (/terms|conditions|\btos\b|legal|terms-of-use|terms-of-service/i.test(`${label} ${raw}`) && termsLinks.length < 5) {
      termsLinks.push({ text: label, href: a.href })
    }
  }

  // Embedded content and form targets: recorded so every URL is visible, never opened or submitted.
  const embedded: [string, string, LinkKind][] = [['iframe[src]', 'src', 'iframe'], ['frame[src]', 'src', 'frame'], ['embed[src]', 'src', 'embed'], ['object[data]', 'data', 'object']]
  const absolute = (v: string) => {
    try {
      return new URL(v, doc.baseURI).href
    } catch {
      return v
    }
  }
  for (const [selector, attr, kind] of embedded) {
    for (const el of Array.from(doc.querySelectorAll(selector))) {
      const v = el.getAttribute(attr) ?? ''
      if (!v || /^(about:|javascript:|data:)/i.test(v) || links.length >= limits.links) continue
      links.push({ text: clip(el.getAttribute('title') || el.getAttribute('name') || el.getAttribute('aria-label'), 500), href: absolute(v), rel: '', kind })
    }
  }
  for (const form of Array.from(doc.querySelectorAll('form'))) {
    const action = form.getAttribute('action')
    if (action === null || /^javascript:/i.test(action) || links.length >= limits.links) continue
    const method = (form.getAttribute('method') || 'get').toUpperCase()
    const label = clip(form.getAttribute('aria-label') || form.getAttribute('name') || form.getAttribute('id') || '', 200)
    links.push({ text: `${method} form${label ? ` (${label})` : ''}`, href: absolute(action || doc.URL), rel: '', kind: 'form' })
  }

  const images: { alt: string; src: string }[] = []
  for (const img of (Array.from(doc.querySelectorAll('img')) as HTMLImageElement[]).slice(0, limits.images)) {
    const src = img.currentSrc || img.src || img.getAttribute('data-src') || ''
    images.push({ alt: clip(img.alt, 1000), src })
  }

  // Structure signature: tag/first-class skeleton of the main content, depth ≤ 4.
  const root = doc.querySelector('main, [role="main"], article') ?? doc.body
  const parts: string[] = []
  const walk = (el: Element, depth: number) => {
    if (depth > 4 || parts.length > 400) return
    const cls = (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean).sort()[0] ?? ''
    parts.push(`${depth}:${el.tagName.toLowerCase()}${cls ? '.' + cls.replace(/\d+/g, '') : ''}`)
    for (const child of Array.from(el.children)) walk(child, depth + 1)
  }
  if (root) walk(root, 0)

  const bodyText = doc.body?.innerText ?? ''
  const pwd = Array.from(doc.querySelectorAll('input[type="password"]')).some(i => (i as HTMLElement).offsetParent !== null)
  const challenge = !!doc.querySelector('#challenge-form, #cf-challenge-running, .cf-browser-verification, #challenge-stage, #cf-please-wait')
  const captcha = !!doc.querySelector(
    'iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="challenges.cloudflare.com"], iframe[src*="turnstile"], .g-recaptcha, .h-captcha, [data-sitekey]'
  )
  const challengeTitle = /just a moment|attention required|access denied|verify you are (a )?human|are you a robot|captcha/i.test(doc.title)
  const paywall = !!doc.querySelector('[class*="paywall" i], [id*="paywall" i], [data-paywall]')

  return {
    title: clip(doc.title, 500),
    meta: {
      description: clip(doc.querySelector('meta[name="description"]')?.getAttribute('content'), 1000),
      canonical: (doc.querySelector('link[rel="canonical"]') as HTMLLinkElement | null)?.href ?? '',
      lang: doc.documentElement.lang ?? '',
    },
    tables,
    text,
    links,
    images,
    termsLinks,
    structure: parts.join('|'),
    textLength: bodyText.length,
    signals: { passwordInput: pwd, captcha, challenge, challengeTitle, paywall },
  }
}

export async function extractHtml(page: Page): Promise<RawHtmlExtraction> {
  return page.evaluate(extractInPage, EXTRACT_LIMITS)
}

/** Decide whether a rendered page is behind an access restriction we must not bypass. */
/** Below this much visible text, a page with a CAPTCHA or login form is treated as a gate. */
const GATE_TEXT_CHARS = 1500

export function restrictionOf(x: Pick<RawHtmlExtraction, 'signals' | 'textLength'>): string | null {
  if (x.signals.challenge || x.signals.challengeTitle) return 'CAPTCHA / bot challenge'
  // A CAPTCHA that only protects a form on a normal content page (e.g. an invisible reCAPTCHA on a
  // contact form) does not restrict the page; one that is essentially the whole page is a gate.
  // Either way the CAPTCHA itself is never touched and forms are never submitted.
  if (x.signals.captcha && x.textLength < GATE_TEXT_CHARS) return 'CAPTCHA gate'
  if (x.signals.passwordInput && x.textLength < GATE_TEXT_CHARS) return 'Login required'
  if (x.signals.paywall) return 'Paywall detected'
  return null
}
