// Server-side only. Forwards requests to the external backend API.

export class UnauthorizedError extends Error {
  constructor() {
    super('Token expired — please update your token in Settings')
    this.name = 'UnauthorizedError'
  }
}

export interface BackendResponse<T = unknown> {
  status: number
  data: T
}

export async function backendRequest<T = unknown>(
  baseUrl: string,
  endpoint: string,
  method: string,
  body: unknown,
  token: string
): Promise<BackendResponse<T>> {
  const url = `${baseUrl.replace(/\/$/, '')}${endpoint}`

  const res = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  if (res.status === 401) throw new UnauthorizedError()

  const data = await res.json().catch(() => null)
  return { status: res.status, data: data as T }
}
