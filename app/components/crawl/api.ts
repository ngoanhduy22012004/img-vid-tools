'use client'
// Browser-side helper for the crawl API: adds the bearer token (when one is saved) and idempotency keys,
// and turns error responses into readable messages.

export const TOKEN_KEY = 'import_bearer_token'

export class CrawlApiError extends Error {
  constructor(public status: number, message: string, public code?: string, public details?: string[]) {
    super(message)
  }
}

export function getToken(): string {
  if (typeof window === 'undefined') return ''
  return localStorage.getItem(TOKEN_KEY) ?? ''
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID().replace(/-/g, '')
}

export async function crawlApi<T>(path: string, init: RequestInit & { idempotencyKey?: string } = {}): Promise<T> {
  const headers = new Headers(init.headers)
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (init.body) headers.set('Content-Type', 'application/json')
  if (init.idempotencyKey) headers.set('Idempotency-Key', init.idempotencyKey)
  const res = await fetch(path, { ...init, headers, cache: 'no-store' })
  const data = await res.json().catch(() => null)
  if (!res.ok || !data?.success) {
    throw new CrawlApiError(res.status, data?.error ?? `Request failed (${res.status})`, data?.code, data?.details)
  }
  return data as T
}

/** Download a protected file (needs the Authorization header, so it can't be a plain link). */
export async function downloadExport(exportId: string, fileName: string): Promise<void> {
  const token = getToken()
  const res = await fetch(`/api/crawl/exports/${exportId}?download=1`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    cache: 'no-store',
  })
  if (!res.ok) {
    const data = await res.json().catch(() => null)
    throw new CrawlApiError(res.status, data?.error ?? 'Download failed')
  }
  const blob = await res.blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
