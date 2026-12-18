import fs from 'node:fs'
import { Readable } from 'node:stream'
import { NextResponse } from 'next/server'
import { withApi, ApiError } from '@/lib/apiGuard'
import { getAccessibleExport, toExportDto } from '@/lib/crawler/service/jobService'
import { isInsideDataDir } from '@/lib/crawler/storage/repo'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** Export status, or the file itself with ?download=1 (owner/admin only, never public). */
export const GET = withApi<{ exportId: string }>(async ({ req, user, params }) => {
  const exp = await getAccessibleExport(user, params.exportId)
  if (req.nextUrl.searchParams.get('download') !== '1') {
    return NextResponse.json({ success: true, export: toExportDto(exp) })
  }
  if (exp.status !== 'ready' || !exp.filePath) throw new ApiError(409, 'The export is not ready.', 'not_ready')
  if (exp.expiresAt.getTime() < Date.now()) throw new ApiError(410, 'This export has expired. Create a new one.', 'expired')
  if (!isInsideDataDir(exp.filePath) || !fs.existsSync(exp.filePath)) throw new ApiError(410, 'The export file is no longer available.', 'gone')

  const stream = Readable.toWeb(fs.createReadStream(exp.filePath)) as unknown as ReadableStream
  return new Response(stream, {
    headers: {
      'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'content-disposition': `attachment; filename="${exp.fileName.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
      'content-length': String(exp.sizeBytes ?? fs.statSync(exp.filePath).size),
      'x-content-sha256': exp.sha256 ?? '',
      'x-content-type-options': 'nosniff',
    },
  })
})
