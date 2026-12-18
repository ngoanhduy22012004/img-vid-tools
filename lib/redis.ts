// Server only. Shared Redis connections (cached across dev hot-reloads).
import IORedis, { type Redis, type RedisOptions } from 'ioredis'

declare global {
  var _crawlRedis: Redis | undefined
}

export function redisUrl(): string {
  const url = process.env.REDIS_URL
  if (!url) throw new Error('REDIS_URL environment variable is not set')
  return url
}

/** General-purpose connection (rate limiter, circuit breaker, API limits, auth cache). */
export function getRedis(): Redis {
  if (!global._crawlRedis) {
    global._crawlRedis = new IORedis(redisUrl(), { maxRetriesPerRequest: 3, enableOfflineQueue: true, lazyConnect: false })
    global._crawlRedis.on('error', err => console.error('[redis]', err.message))
  }
  return global._crawlRedis
}

/** BullMQ needs its own connections with maxRetriesPerRequest = null for blocking commands. */
export function bullConnectionOptions(): RedisOptions & { url: string } {
  return { url: redisUrl(), maxRetriesPerRequest: null, enableReadyCheck: true }
}

export function createBullConnection(): Redis {
  const conn = new IORedis(redisUrl(), { maxRetriesPerRequest: null, enableReadyCheck: true })
  conn.on('error', err => console.error('[redis:bullmq]', err.message))
  return conn
}
