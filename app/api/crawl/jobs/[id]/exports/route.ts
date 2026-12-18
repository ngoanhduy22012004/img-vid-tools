import { NextResponse } from 'next/server'
import { withApi, readJson, idempotencyKey } from '@/lib/apiGuard'
import { ExportSchema, createExport, getAccessibleJob, toExportDto } from '@/lib/crawler/service/jobService'
import { CrawlExport } from '@/models/CrawlExport'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Params = { id: string }

export const POST = withApi<Params>(async ({ req, user, params }) => {
  const key = idempotencyKey(req)
  const input = await readJson(req, ExportSchema)
  const job = await getAccessibleJob(user, params.id)
  const exp = await createExport(user, job, input, key)
  return NextResponse.json({ success: true, export: toExportDto(exp) }, { status: 202 })
}, { strict: true })

export const GET = withApi<Params>(async ({ user, params }) => {
  const job = await getAccessibleJob(user, params.id)
  const filter: Record<string, unknown> = { jobId: String(job._id) }
  if (!user.isAdmin) filter.includeSensitive = false
  const exports = await CrawlExport.find(filter).sort({ createdAt: -1 }).limit(20)
  return NextResponse.json({ success: true, exports: exports.map(toExportDto) })
})
