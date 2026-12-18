// Server only. robots.txt fetch + explicit status policy (Principle 2.1, Discovery guardrails).
//   2xx            → parse and enforce
//   404 / 410      → none published (still honour every other restriction)
//   401 / 403      → treated as "disallow all" (conservative)
//   5xx / network  → fail closed ("unavailable"): crawling may not start / must pause
import { createHash } from 'node:crypto'
import robotsParser from 'robots-parser'
import { DISCOVERY, ROBOTS_UA_TOKEN } from '../config'
import { pinnedFetchFollow } from '../security/pinnedFetch'
import type { RobotsInfo } from '@/types/crawl'

export interface RobotsPolicy {
  info: RobotsInfo
  isAllowed(url: string): boolean
}

type Parsed = ReturnType<typeof robotsParser>

function makePolicy(info: RobotsInfo, parsed: Parsed | null): RobotsPolicy {
  return {
    info,
    isAllowed(url: string) {
      switch (info.status) {
        case 'ok': return parsed?.isAllowed(url, ROBOTS_UA_TOKEN) !== false
        case 'not_found': return true
        case 'forbidden':
        case 'unavailable': return false
      }
    },
  }
}

function summarize(text: string): string {
  // Keep only the groups that apply to us or to everyone; trimmed for audit display.
  const lines = text.split(/\r?\n/).map(l => l.replace(/#.*$/, '').trim()).filter(Boolean)
  const out: string[] = []
  let applies = false
  for (const line of lines) {
    const [rawKey, ...rest] = line.split(':')
    const key = rawKey.trim().toLowerCase()
    const value = rest.join(':').trim()
    if (key === 'user-agent') {
      applies = value === '*' || value.toLowerCase() === ROBOTS_UA_TOKEN.toLowerCase()
      if (applies) out.push(`User-agent: ${value}`)
    } else if (applies && (key === 'allow' || key === 'disallow' || key === 'crawl-delay')) {
      out.push(`${rawKey.trim()}: ${value}`)
    }
    if (out.length >= 60) break
  }
  return out.join('\n')
}

export async function fetchRobots(origin: string, startUrl: string): Promise<RobotsPolicy> {
  const robotsUrl = `${origin}/robots.txt`
  const fetchedAt = new Date().toISOString()
  try {
    const res = await pinnedFetchFollow(robotsUrl, {
      maxBytes: DISCOVERY.robotsMaxBytes,
      maxRedirects: DISCOVERY.maxRedirects,
      timeoutMs: 15_000,
      headers: { accept: 'text/plain,*/*;q=0.5' },
    })
    if (res.status >= 200 && res.status < 300) {
      const text = res.body.toString('utf8')
      const parsed = robotsParser(robotsUrl, text)
      const delay = parsed.getCrawlDelay(ROBOTS_UA_TOKEN)
      const info: RobotsInfo = {
        status: 'ok',
        httpStatus: res.status,
        fetchedAt,
        sha256: createHash('sha256').update(text).digest('hex'),
        crawlDelaySec: typeof delay === 'number' && delay > 0 ? delay : undefined,
        startUrlAllowed: parsed.isAllowed(startUrl, ROBOTS_UA_TOKEN) !== false,
        sitemaps: parsed.getSitemaps().slice(0, 10),
        ruleSummary: summarize(text),
      }
      return makePolicy(info, parsed)
    }
    if (res.status === 404 || res.status === 410) {
      return makePolicy({ status: 'not_found', httpStatus: res.status, fetchedAt, startUrlAllowed: true, sitemaps: [] }, null)
    }
    if (res.status === 401 || res.status === 403) {
      return makePolicy({ status: 'forbidden', httpStatus: res.status, fetchedAt, startUrlAllowed: false, sitemaps: [] }, null)
    }
    // 5xx, 429 and anything unexpected → fail closed.
    return makePolicy({ status: 'unavailable', httpStatus: res.status, fetchedAt, startUrlAllowed: false, sitemaps: [] }, null)
  } catch {
    return makePolicy({ status: 'unavailable', fetchedAt, startUrlAllowed: false, sitemaps: [] }, null)
  }
}

/** Rebuild a policy from a stored RobotsInfo is not possible without the text; callers re-fetch. */
export function robotsBlocksCrawl(info: RobotsInfo): string | null {
  if (info.status === 'unavailable') return 'robots.txt could not be verified (server error or network failure)'
  if (info.status === 'forbidden') return 'robots.txt is access-restricted (401/403) — treated as disallow all'
  if (!info.startUrlAllowed) return 'robots.txt disallows the start URL for this crawler'
  return null
}
