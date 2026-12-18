// Server only. Global per-domain politeness limiter shared by every job and worker (Redis).
// - Spacing: at most one request start per `delay` per host.
// - Concurrency: at most N in-flight requests per host (slots expire so a crash can't leak them).
// - Penalty: after 429/503 the host's delay grows and is never automatically reduced.
// - Retry-After: when sent, it decides the next allowed time.
import { randomUUID } from 'node:crypto'
import { getRedis } from '@/lib/redis'
import { RATE } from '../config'

const ACQUIRE = `
pcall(redis.replicate_commands)
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local minDelay = tonumber(ARGV[1])
local concurrency = tonumber(ARGV[2])
local ttl = tonumber(ARGV[3])
local slot = ARGV[4]
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now)
if redis.call('ZCARD', KEYS[2]) >= concurrency then return {0, 250} end
local nextAt = tonumber(redis.call('GET', KEYS[1]) or '0')
if now < nextAt then return {0, nextAt - now} end
local penalty = tonumber(redis.call('GET', KEYS[3]) or '0')
local delay = math.max(minDelay, penalty)
redis.call('ZADD', KEYS[2], now + ttl, slot)
redis.call('PEXPIRE', KEYS[2], ttl * 2)
redis.call('SET', KEYS[1], now + delay, 'PX', delay + 60000)
return {1, 0}
`

const PENALIZE = `
pcall(redis.replicate_commands)
local t = redis.call('TIME')
local now = tonumber(t[1]) * 1000 + math.floor(tonumber(t[2]) / 1000)
local base = tonumber(ARGV[1])
local cap = tonumber(ARGV[2])
local retryAfter = tonumber(ARGV[3])
local minDelay = tonumber(ARGV[4])
local old = tonumber(redis.call('GET', KEYS[3]) or '0')
local p = math.min(cap, math.max(base, old * 2))
redis.call('SET', KEYS[3], p, 'PX', 6 * 3600 * 1000)
local wait = p
if retryAfter > 0 then wait = math.max(retryAfter, minDelay) end
local nextAt = tonumber(redis.call('GET', KEYS[1]) or '0')
local candidate = now + wait
if candidate > nextAt then redis.call('SET', KEYS[1], candidate, 'PX', wait + 60000) end
return p
`

function keys(host: string): [string, string, string] {
  const h = host.toLowerCase()
  return [`crawl:dom:${h}:next`, `crawl:dom:${h}:inflight`, `crawl:dom:${h}:penalty`]
}

export interface Slot {
  host: string
  id: string
}

export interface AcquireOptions {
  minDelayMs: number
  concurrency: number
  signal?: AbortSignal
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms)
    signal?.addEventListener('abort', () => {
      clearTimeout(t)
      reject(new Error('aborted'))
    }, { once: true })
  })

/** Wait until this host may receive another request, then hold a slot. */
export async function acquireSlot(host: string, opts: AcquireOptions): Promise<Slot> {
  const id = randomUUID()
  const redis = getRedis()
  for (;;) {
    if (opts.signal?.aborted) throw new Error('aborted')
    const [ok, waitMs] = (await redis.eval(
      ACQUIRE, 3, ...keys(host), opts.minDelayMs, opts.concurrency, RATE.inflightTtlMs, id
    )) as [number, number]
    if (ok === 1) return { host, id }
    await sleep(Math.min(Math.max(waitMs, 50), 5_000), opts.signal)
  }
}

export async function releaseSlot(slot: Slot): Promise<void> {
  await getRedis().zrem(keys(slot.host)[1], slot.id)
}

/** Record a 429/503. Returns the new penalty delay (ms). */
export async function penalize(host: string, retryAfterMs: number | null, minDelayMs: number): Promise<number> {
  const p = await getRedis().eval(
    PENALIZE, 3, ...keys(host), RATE.penaltyAfter429Ms, RATE.maxRetryAfterMs, retryAfterMs ?? 0, minDelayMs
  )
  return Number(p)
}

export async function currentPenalty(host: string): Promise<number> {
  return Number((await getRedis().get(keys(host)[2])) ?? 0)
}

/** Parse Retry-After (seconds or HTTP date), capped. */
export function parseRetryAfter(value: string | undefined | null, now = Date.now()): number | null {
  if (!value) return null
  const trimmed = value.trim()
  if (/^\d+$/.test(trimmed)) return Math.min(Number(trimmed) * 1000, RATE.maxRetryAfterMs)
  const date = Date.parse(trimmed)
  if (Number.isNaN(date)) return null
  return Math.min(Math.max(0, date - now), RATE.maxRetryAfterMs)
}

export async function clearDomainKeys(host: string): Promise<void> {
  await getRedis().del(...keys(host))
}
