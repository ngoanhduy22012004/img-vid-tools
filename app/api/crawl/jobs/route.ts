import { NextResponse } from 'next/server'
import { withApi } from '@/lib/apiGuard'
import { listJobs } from '@/lib/crawler/service/jobService'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Own jobs; admins can pass ?all=1 to see every job. */
export const GET = withApi(async ({ req, user }) => {
  const all = req.nextUrl.searchParams.get('all') === '1'
  return NextResponse.json({ success: true, jobs: await listJobs(user, all), isAdmin: user.isAdmin })
})
