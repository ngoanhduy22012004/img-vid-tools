// Server only. Common wrapper for crawl API routes: auth, body size limit, rate limits,
// strict input parsing and safe error responses (API Security guardrails).
import { randomUUID } from 'node:crypto'
import { NextResponse, type NextRequest } from 'next/server'
import { z, ZodError } from 'zod'
import { connectDB } from '@/lib/mongo'
import { getRedis } from '@/lib/redis'
import { requireUser, AuthError, type AuthUser } from '@/lib/auth'
import { API } from '@/lib/crawler/config'
import { GuardError } from '@/lib/crawler/security/urlGuard'
import { TransitionError } from '@/lib/crawler/control/stateMachine'

export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public details?: string[]) {
    super(message)
    this.name = 'ApiError'
  }
}

export const notFound = () => new ApiError(404, 'Not found', 'not_found')

export interface ApiContext<P> {
  req: NextRequest
  user: AuthUser
  params: P
  requestId: string
}

function clientIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  return fwd || (req as NextRequest & { ip?: string }).ip || 'unknown'
}

async function rateLimit(bucket: string, perMin: number): Promise<void> {
  const key = `crawl:rl:${bucket}:${Math.floor(Date.now() / 60_000)}`
  const redis = getRedis()
  const n = await redis.incr(key)
  if (n === 1) await redis.expire(key, 70)
  if (n > perMin) throw new ApiError(429, 'Too many requests — please slow down.', 'rate_limited')
}

export function withApi<P = Record<string, never>>(
  handler: (ctx: ApiContext<P>) => Promise<Response>,
  opts: { strict?: boolean } = {}
) {
  return async (req: NextRequest, context: { params: P }): Promise<Response> => {
    const requestId = randomUUID()
    try {
      const len = Number(req.headers.get('content-length') ?? 0)
      if (len > API.maxBodyBytes) throw new ApiError(413, 'Request body too large', 'too_large')
      await rateLimit(`ip:${clientIp(req)}`, API.ratePerMin * 2)
      const user = await requireUser(req)
      await rateLimit(`user:${user.userId}`, API.ratePerMin)
      if (opts.strict) await rateLimit(`strict:${user.userId}`, API.strictRatePerMin)
      await connectDB()
      const res = await handler({ req, user, params: context?.params ?? ({} as P), requestId })
      res.headers.set('x-request-id', requestId)
      res.headers.set('cache-control', 'no-store')
      return res
    } catch (err) {
      return errorResponse(err, requestId)
    }
  }
}

export function errorResponse(err: unknown, requestId: string): NextResponse {
  const body = (status: number, error: string, code?: string, details?: string[]) =>
    NextResponse.json({ success: false, error, code, details, requestId }, { status, headers: { 'x-request-id': requestId, 'cache-control': 'no-store' } })
  if (err instanceof ApiError) return body(err.status, err.message, err.code, err.details)
  if (err instanceof AuthError) return body(err.status, err.message, err.status === 401 ? 'unauthorized' : 'auth_unavailable')
  if (err instanceof GuardError) return body(400, err.message, err.code)
  if (err instanceof TransitionError) return body(409, 'This action is not allowed in the job’s current state.', 'conflict')
  if (err instanceof ZodError) {
    return body(400, 'Invalid request', 'invalid_request', err.issues.slice(0, 10).map(i => `${i.path.join('.') || 'body'}: ${i.message}`))
  }
  console.error(`[crawl:api] ${requestId}`, err)
  return body(500, 'Something went wrong. Please try again.', 'internal')
}

/** Read and validate a JSON body with a hard byte cap (even without Content-Length). */
export async function readJson<T>(req: NextRequest, schema: z.ZodType<T>): Promise<T> {
  const reader = req.body?.getReader()
  if (!reader) throw new ApiError(400, 'Request body required', 'invalid_request')
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > API.maxBodyBytes) {
      await reader.cancel()
      throw new ApiError(413, 'Request body too large', 'too_large')
    }
    chunks.push(value)
  }
  let data: unknown
  try {
    data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new ApiError(400, 'Body must be valid JSON', 'invalid_request')
  }
  return schema.parse(data)
}

const IDEMPOTENCY = /^[A-Za-z0-9_-]{8,64}$/

export function idempotencyKey(req: NextRequest): string | undefined {
  const v = req.headers.get('idempotency-key')
  if (!v) return undefined
  if (!IDEMPOTENCY.test(v)) throw new ApiError(400, 'Invalid Idempotency-Key header', 'invalid_request')
  return v
}
