import { NextResponse } from 'next/server'
import { withApi, readJson } from '@/lib/apiGuard'
import { DiscoverSchema, discoverAndCreate, toSummary } from '@/lib/crawler/service/jobService'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/** Run pre-crawl discovery for a URL and create a job in the "discovered" state. */
export const POST = withApi(async ({ req, user }) => {
  const input = await readJson(req, DiscoverSchema)
  const job = await discoverAndCreate(user, input)
  return NextResponse.json({ success: true, job: toSummary(job) }, { status: 201 })
}, { strict: true })
