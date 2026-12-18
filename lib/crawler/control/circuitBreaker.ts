// Server only. Per-domain circuit breaker (Redis), shared across jobs and workers.
//  closed    → requests allowed; consecutive failures counted
//  open      → requests blocked
//    kind 'network' | 'rate': after a cool-down one probe is allowed (half_open)
//    kind 'restricted': stays open until an operator acknowledges
//  half_open → one probe; success closes, failure re-opens
import { getRedis } from '@/lib/redis'
import { CIRCUIT } from '../config'

export type FailureKind = 'network' | 'rate' | 'restricted'

export interface BreakerState {
  state: 'closed' | 'open' | 'half_open'
  kind?: FailureKind
  openedAt?: number
  reason?: string
}

const key = (host: string) => `crawl:cb:${host.toLowerCase()}`

const THRESHOLD: Record<FailureKind, number> = {
  network: CIRCUIT.failureThreshold,
  rate: CIRCUIT.rateLimitThreshold,
  restricted: CIRCUIT.restrictedThreshold,
}

const FIELD: Record<FailureKind, string> = { network: 'netFails', rate: 'rateFails', restricted: 'restricted' }

/** Returns whether a request may go out now. Moves open→half_open after the cool-down. */
export async function checkBreaker(host: string): Promise<{ allow: boolean } & BreakerState> {
  const redis = getRedis()
  const h = await redis.hgetall(key(host))
  const state = (h.state as BreakerState['state']) || 'closed'
  const kind = h.kind as FailureKind | undefined
  const openedAt = h.openedAt ? Number(h.openedAt) : undefined
  if (state === 'closed') return { allow: true, state }
  if (state === 'open') {
    if (kind !== 'restricted' && openedAt && Date.now() - openedAt >= CIRCUIT.coolDownMs) {
      // Only one caller wins the probe.
      const won = await redis.hsetnx(key(host), 'probe', String(Date.now()))
      if (won) {
        await redis.hset(key(host), 'state', 'half_open')
        return { allow: true, state: 'half_open', kind, openedAt, reason: h.reason }
      }
    }
    return { allow: false, state, kind, openedAt, reason: h.reason }
  }
  // half_open: the probe is already out.
  return { allow: false, state, kind, openedAt, reason: h.reason }
}

export async function recordSuccess(host: string): Promise<void> {
  const redis = getRedis()
  const state = await redis.hget(key(host), 'state')
  if (state === 'half_open' || state === 'closed' || !state) {
    await redis.del(key(host))
  }
}

/** Count a failure. Returns the breaker state after counting (open = threshold hit). */
export async function recordFailure(host: string, kind: FailureKind, reason: string): Promise<BreakerState> {
  const redis = getRedis()
  const k = key(host)
  const current = await redis.hget(k, 'state')
  if (current === 'half_open') {
    await redis.hset(k, { state: 'open', kind, openedAt: Date.now(), reason })
    await redis.hdel(k, 'probe')
    await redis.pexpire(k, 24 * 3600 * 1000)
    return { state: 'open', kind, openedAt: Date.now(), reason }
  }
  const n = await redis.hincrby(k, FIELD[kind], 1)
  // A different kind of failure does not reset the others, but a success resets all.
  if (n >= THRESHOLD[kind]) {
    await redis.hset(k, { state: 'open', kind, openedAt: Date.now(), reason })
    await redis.hdel(k, 'probe')
    await redis.pexpire(k, 24 * 3600 * 1000)
    return { state: 'open', kind, openedAt: Date.now(), reason }
  }
  await redis.pexpire(k, 24 * 3600 * 1000)
  return { state: 'closed' }
}

/** Operator acknowledgement: clear the breaker for this host. */
export async function resetBreaker(host: string): Promise<void> {
  await getRedis().del(key(host))
}
