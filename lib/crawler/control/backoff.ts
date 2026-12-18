// Pure retry backoff: exponential with full jitter, floored at the politeness delay.
import { RETRY } from '../config'

export function backoffDelay(attempt: number, minDelayMs: number, random: () => number = Math.random): number {
  const exp = Math.min(RETRY.maxDelayMs, RETRY.baseDelayMs * 2 ** Math.max(0, attempt - 1))
  return Math.max(minDelayMs, Math.round(random() * exp))
}

/** Retry-After (if given) always wins over the computed backoff. */
export function retryDelay(attempt: number, minDelayMs: number, retryAfterMs: number | null, random?: () => number): number {
  if (retryAfterMs !== null && retryAfterMs !== undefined) return Math.max(retryAfterMs, minDelayMs)
  return backoffDelay(attempt, minDelayMs, random)
}
