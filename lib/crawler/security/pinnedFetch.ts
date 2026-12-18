// Server only. Outbound HTTP that is safe against SSRF and DNS rebinding.
// - The DNS answer is validated inside the socket's own lookup, and the socket connects
//   to exactly that validated address (no second resolution between check and connect).
// - Redirects are never followed implicitly; each hop is re-validated.
// - Bodies are streamed with a hard byte cap (also applied after decompression).
import { Readable } from 'node:stream'
import zlib from 'node:zlib'
import { Agent, request } from 'undici'
import { CRAWLER_USER_AGENT, FETCH } from '../config'
import { GuardError, parseHttpUrl, resolvePublic, inScope, type Scope } from './urlGuard'
import type { LookupFunction } from 'node:net'

export class TooLargeError extends Error {
  constructor(limit: number) {
    super(`Response exceeded ${Math.round(limit / 1024)} KB limit`)
    this.name = 'TooLargeError'
  }
}

/** net/tls lookup that only ever hands back validated public addresses. */
const guardedLookup: LookupFunction = (hostname, options, callback) => {
  resolvePublic(hostname)
    .then(addrs => {
      const opts = (typeof options === 'object' && options) || {}
      const wanted = (opts as { family?: number }).family
      const pick = addrs.filter(a => !wanted || a.family === wanted)
      const list = pick.length ? pick : addrs
      if ((opts as { all?: boolean }).all) {
        ;(callback as unknown as (e: null, a: { address: string; family: number }[]) => void)(null, list)
      } else {
        callback(null, list[0].address, list[0].family)
      }
    })
    .catch(err => callback(err as NodeJS.ErrnoException, '', 4))
}

declare global {
  var _crawlerAgent: Agent | undefined
}

function agent(): Agent {
  if (!global._crawlerAgent) {
    global._crawlerAgent = new Agent({
      connect: { lookup: guardedLookup, timeout: FETCH.headersTimeoutMs },
      headersTimeout: FETCH.headersTimeoutMs,
      bodyTimeout: 30_000,
      keepAliveTimeout: 10_000,
      connections: 16,
    })
  }
  return global._crawlerAgent
}

const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer',
  'transfer-encoding', 'upgrade', 'host', 'content-length', 'accept-encoding',
])

export interface PinnedRequestOptions {
  method?: string
  headers?: Record<string, string>
  body?: Buffer | null
  maxBytes?: number
  timeoutMs?: number
  signal?: AbortSignal
}

export interface PinnedResponse {
  url: string
  status: number
  headers: Record<string, string>
  body: Buffer
  elapsedMs: number
}

function flattenHeaders(h: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(h)) {
    if (v === undefined) continue
    out[k.toLowerCase()] = Array.isArray(v) ? v.join(k.toLowerCase() === 'set-cookie' ? '\n' : ', ') : v
  }
  return out
}

async function readCapped(stream: Readable, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of stream) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array)
    total += buf.length
    if (total > limit) {
      stream.destroy()
      throw new TooLargeError(limit)
    }
    chunks.push(buf)
  }
  return Buffer.concat(chunks)
}

function decoder(encoding: string | undefined): NodeJS.ReadWriteStream | null {
  switch ((encoding ?? '').trim().toLowerCase()) {
    case 'gzip':
    case 'x-gzip': return zlib.createGunzip()
    case 'deflate': return zlib.createInflate()
    case 'br': return zlib.createBrotliDecompress()
    default: return null
  }
}

/** One HTTP exchange, no redirect following. Validates the URL and pins the connection IP. */
export async function pinnedRequest(rawUrl: string, opts: PinnedRequestOptions = {}): Promise<PinnedResponse> {
  const url = parseHttpUrl(rawUrl)
  const limit = opts.maxBytes ?? FETCH.maxResponseBytes
  const started = Date.now()

  const headers: Record<string, string> = {}
  for (const [k, v] of Object.entries(opts.headers ?? {})) {
    if (!HOP_BY_HOP.has(k.toLowerCase())) headers[k.toLowerCase()] = v
  }
  headers['user-agent'] = CRAWLER_USER_AGENT
  headers['accept-encoding'] = 'gzip, deflate, br'

  const timeout = AbortSignal.timeout(opts.timeoutMs ?? 30_000)
  const signal = opts.signal ? anySignal([opts.signal, timeout]) : timeout

  const res = await request(url, {
    dispatcher: agent(),
    method: (opts.method ?? 'GET') as 'GET',
    headers,
    body: opts.body ?? undefined,
    signal,
    maxRedirections: 0,
  })

  const resHeaders = flattenHeaders(res.headers as Record<string, string | string[] | undefined>)
  const declared = Number(resHeaders['content-length'])
  if (Number.isFinite(declared) && declared > limit) {
    res.body.destroy()
    throw new TooLargeError(limit)
  }

  const dec = decoder(resHeaders['content-encoding'])
  const source = dec ? (res.body as unknown as Readable).pipe(dec) as unknown as Readable : (res.body as unknown as Readable)
  // Cap applies to the decoded size too (decompression-bomb defence).
  const body = await readCapped(source, limit)
  if (dec) delete resHeaders['content-encoding']
  delete resHeaders['content-length']
  delete resHeaders['transfer-encoding']

  return { url: url.href, status: res.statusCode, headers: resHeaders, body, elapsedMs: Date.now() - started }
}

export interface FollowOptions extends PinnedRequestOptions {
  maxRedirects?: number
  /** When set, every hop must stay inside this scope. */
  scope?: Scope | null
}

/** GET with manual redirect following; each hop is re-validated (scheme, scope, IP). */
export async function pinnedFetchFollow(rawUrl: string, opts: FollowOptions = {}): Promise<PinnedResponse & { redirects: string[] }> {
  const maxRedirects = opts.maxRedirects ?? FETCH.maxRedirects
  const redirects: string[] = []
  let current = parseHttpUrl(rawUrl)
  for (let hop = 0; hop <= maxRedirects; hop++) {
    if (opts.scope && !inScope(current, opts.scope)) {
      throw new GuardError('out_of_scope', `Redirect left the allowed site: ${current.origin}`)
    }
    const res = await pinnedRequest(current.href, opts)
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      const next = parseHttpUrl(res.headers.location, current)
      redirects.push(next.href)
      current = next
      continue
    }
    return { ...res, redirects }
  }
  throw new GuardError('too_many_redirects', 'Too many redirects')
}

function anySignal(signals: AbortSignal[]): AbortSignal {
  const ctrl = new AbortController()
  for (const s of signals) {
    if (s.aborted) {
      ctrl.abort(s.reason)
      break
    }
    s.addEventListener('abort', () => ctrl.abort(s.reason), { once: true })
  }
  return ctrl.signal
}

export function contentTypeOf(headers: Record<string, string>): string {
  return (headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
}

export function isJsonType(ct: string): boolean {
  return ct === 'application/json' || ct.endsWith('+json') || ct === 'text/json'
}
