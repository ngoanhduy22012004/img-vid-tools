import { NextResponse } from 'next/server'
import { withApi } from '@/lib/apiGuard'
import { getAccessibleJob } from '@/lib/crawler/service/jobService'
import { listSheets } from '@/lib/crawler/export/sheetModel'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Sheets the export will contain, with row counts (drives the preview tabs). */
export const GET = withApi<{ id: string }>(async ({ user, params }) => {
  const job = await getAccessibleJob(user, params.id)
  return NextResponse.json({ success: true, sheets: await listSheets(job) })
})
