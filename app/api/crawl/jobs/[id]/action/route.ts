import { NextResponse } from 'next/server'
import { withApi, readJson, idempotencyKey } from '@/lib/apiGuard'
import { ActionSchema, applyAction, getAccessibleJob } from '@/lib/crawler/service/jobService'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** pause | resume | stop | acknowledge | recrawl */
export const POST = withApi<{ id: string }>(async ({ req, user, params }) => {
  const key = idempotencyKey(req)
  const { action } = await readJson(req, ActionSchema)
  const job = await getAccessibleJob(user, params.id)
  const result = await applyAction(user, job, action, key)
  return NextResponse.json({ success: true, ...result })
})
