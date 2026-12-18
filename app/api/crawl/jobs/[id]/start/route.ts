import { NextResponse } from 'next/server'
import { withApi, readJson, idempotencyKey } from '@/lib/apiGuard'
import { StartSchema, getAccessibleJob, startJob } from '@/lib/crawler/service/jobService'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

export const POST = withApi<{ id: string }>(async ({ req, user, params }) => {
  const key = idempotencyKey(req)
  const input = await readJson(req, StartSchema)
  const job = await getAccessibleJob(user, params.id)
  const result = await startJob(user, job, input, key)
  return NextResponse.json({ success: true, ...result })
}, { strict: true })
