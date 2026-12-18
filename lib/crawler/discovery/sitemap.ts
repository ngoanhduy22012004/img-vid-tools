// Server only. Sitemap reading for URL discovery (bounded, scope-checked).
import { DISCOVERY } from '../config'
import { pinnedFetchFollow } from '../security/pinnedFetch'
import { inScope, parseHttpUrl, type Scope } from '../security/urlGuard'

const LOC = /<loc>\s*([^<\s]+)\s*<\/loc>/gi

function decodeXml(s: string): string {
  return s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
}

async function fetchXml(url: string): Promise<string | null> {
  if (/\.gz$/i.test(url)) return null
  try {
    const res = await pinnedFetchFollow(url, { maxBytes: DISCOVERY.sitemapMaxBytes, timeoutMs: 20_000, headers: { accept: 'application/xml,text/xml;q=0.9,*/*;q=0.5' } })
    if (res.status < 200 || res.status >= 300) return null
    return res.body.toString('utf8')
  } catch {
    return null
  }
}

export interface SitemapResult {
  found: boolean
  urls: string[]
  sampled: boolean
}

/** Read up to `limit` in-scope page URLs from the given sitemaps (follows ≤`maxChildren` child sitemaps of an index). */
export async function readSitemaps(candidates: string[], scope: Scope, limit: number, maxChildren = 3): Promise<SitemapResult> {
  const urls = new Set<string>()
  let found = false
  let sampled = false
  const queue = [...candidates]
  let fetched = 0
  while (queue.length && fetched < maxChildren + 1 && urls.size < limit) {
    const sm = queue.shift()!
    try {
      parseHttpUrl(sm)
    } catch {
      continue
    }
    const xml = await fetchXml(sm)
    fetched++
    if (!xml || !/<(urlset|sitemapindex)\b/i.test(xml)) continue
    found = true
    const locs = Array.from(xml.matchAll(LOC), m => decodeXml(m[1]))
    if (/<sitemapindex\b/i.test(xml)) {
      if (locs.length > maxChildren) sampled = true
      queue.push(...locs.slice(0, maxChildren))
      continue
    }
    for (const loc of locs) {
      if (urls.size >= limit) {
        sampled = true
        break
      }
      try {
        const u = parseHttpUrl(loc)
        if (inScope(u, scope)) urls.add(u.href)
      } catch {
        // ignore invalid entries
      }
    }
  }
  return { found, urls: Array.from(urls), sampled }
}
