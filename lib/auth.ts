// Server only. Authentication for the crawl API is optional:
// - CRAWLER_AUTH_URL not set → single-user mode: no token needed, every request acts as one
//   local admin. Only for a private machine — anyone who can reach the server gets full access.
// - CRAWLER_AUTH_URL set → each call needs the backend bearer token (the same token the Data
//   Import tool uses), validated against that "who am I" endpoint. It is configured ONLY via
//   server env vars (never via the unauthenticated settings UI), so nobody can repoint
//   authentication at a server they control.
import { createHash } from 'node:crypto'
import type { NextRequest } from 'next/server'
import { getRedis } from '@/lib/redis'
import { API } from '@/lib/crawler/config'

export interface AuthUser {
  userId: string
  role: string
  isAdmin: boolean
}

export class AuthError extends Error {
  constructor(public status: 401 | 403 | 503, message: string) {
    super(message)
    this.name = 'AuthError'
  }
}

function authConfig(url: string) {
  return {
    url,
    userIdField: process.env.CRAWLER_AUTH_USER_ID_FIELD || 'id',
    roleField: process.env.CRAWLER_AUTH_ROLE_FIELD || 'role',
    adminRoles: (process.env.CRAWLER_ADMIN_ROLES || 'admin').split(',').map(r => r.trim().toLowerCase()).filter(Boolean),
  }
}

function getPath(obj: unknown, path: string): unknown {
  return path.split('.').reduce<unknown>((o, k) => (o && typeof o === 'object' ? (o as Record<string, unknown>)[k] : undefined), obj)
}

function bearer(req: NextRequest): string {
  const h = req.headers.get('authorization') ?? ''
  const m = /^Bearer\s+(.{8,4096})$/i.exec(h.trim())
  if (!m) throw new AuthError(401, 'Missing bearer token — set it in Data Import → Settings.')
  return m[1].trim()
}

const LOCAL_USER: AuthUser = { userId: 'local', role: 'admin', isAdmin: true }

export async function requireUser(req: NextRequest): Promise<AuthUser> {
  const authUrl = process.env.CRAWLER_AUTH_URL?.trim()
  if (!authUrl) return LOCAL_USER
  const token = bearer(req)
  const cfg = authConfig(authUrl)
  // Cache by hash only: the token itself is never stored or logged.
  const cacheKey = `crawl:auth:${createHash('sha256').update(token).digest('hex')}`
  const redis = getRedis()
  const cached = await redis.get(cacheKey).catch(() => null)
  if (cached) return JSON.parse(cached) as AuthUser

  let res: Response
  try {
    res = await fetch(cfg.url, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    })
  } catch {
    throw new AuthError(503, 'Authentication service is unreachable.')
  }
  if (res.status === 401 || res.status === 403) throw new AuthError(401, 'Token expired or invalid — update it in Data Import → Settings.')
  if (!res.ok) throw new AuthError(503, 'Authentication service error.')
  const body = await res.json().catch(() => null)
  const rawId = getPath(body, cfg.userIdField) ?? getPath(body, `data.${cfg.userIdField}`) ?? getPath(body, `user.${cfg.userIdField}`)
  if (rawId === undefined || rawId === null || rawId === '') throw new AuthError(401, 'Could not identify the user from the token.')
  const rawRole = getPath(body, cfg.roleField) ?? getPath(body, `data.${cfg.roleField}`) ?? getPath(body, `user.${cfg.roleField}`)
  const roles = (Array.isArray(rawRole) ? rawRole : [rawRole]).filter(Boolean).map(r => String(r).toLowerCase())
  const user: AuthUser = {
    userId: String(rawId),
    role: roles.join(',') || 'user',
    isAdmin: roles.some(r => cfg.adminRoles.includes(r)),
  }
  await redis.set(cacheKey, JSON.stringify(user), 'EX', API.authCacheSec).catch(() => undefined)
  return user
}

/** Owner or admin; anything else looks like "not found" (no existence leak). */
export function canAccess(user: AuthUser, ownerId: string): boolean {
  return user.isAdmin || user.userId === ownerId
}
