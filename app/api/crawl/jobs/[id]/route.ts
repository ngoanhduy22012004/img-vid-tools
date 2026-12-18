import { NextResponse } from 'next/server'
import { withApi } from '@/lib/apiGuard'
import { deleteJob, getAccessibleJob, toDetail } from '@/lib/crawler/service/jobService'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Params = { id: string }

export const GET = withApi<Params>(async ({ user, params }) => {
  const job = await getAccessibleJob(user, params.id)
  return NextResponse.json({ success: true, job: await toDetail(job), isAdmin: user.isAdmin })
})

export const DELETE = withApi<Params>(async ({ user, params }) => {
  const job = await getAccessibleJob(user, params.id)
  const removed = await deleteJob(user, job)
  return NextResponse.json({ success: true, removed })
})
