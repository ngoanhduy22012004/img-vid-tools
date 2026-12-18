import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withApi } from '@/lib/apiGuard'
import { API } from '@/lib/crawler/config'
import { previewRows, SHEET_ORDER } from '@/lib/crawler/export/sheetModel'
import { getAccessibleJob } from '@/lib/crawler/service/jobService'
import type { SheetKey } from '@/types/crawl'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const QuerySchema = z.object({
  sheet: z.enum(SHEET_ORDER as [SheetKey, ...SheetKey[]]),
  page: z.coerce.number().int().min(0).max(100_000).default(0),
  q: z.string().max(200).optional(),
  sort: z.string().regex(/^[A-Za-z0-9_]{1,40}$/).optional(),
  dir: z.enum(['asc', 'desc']).optional(),
  table: z.coerce.number().int().min(0).max(100_000).optional(),
}).strict()

/** Server-paginated preview rows — same sheet model as the Excel export (always PII-masked). */
export const GET = withApi<{ id: string }>(async ({ req, user, params }) => {
  const query = QuerySchema.parse(Object.fromEntries(req.nextUrl.searchParams.entries()))
  const job = await getAccessibleJob(user, params.id)
  const res = await previewRows(job, query.sheet, {
    page: query.page, pageSize: API.previewPageSize, q: query.q?.trim() || undefined, sort: query.sort, dir: query.dir, tableIndex: query.table,
  })
  return NextResponse.json({ success: true, ...res })
})
