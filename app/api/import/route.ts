import { NextRequest, NextResponse } from 'next/server'
import { connectDB } from '@/lib/mongo'
import { ImportHistory } from '@/models/ImportHistory'
import { ImportSnapshot } from '@/models/ImportSnapshot'
import { Settings } from '@/models/Settings'
import { EntityConfigModel } from '@/models/EntityConfig'
import { chunk } from '@/lib/chunker'
import { backendRequest, UnauthorizedError } from '@/lib/apiClient'
import type { ImportRequest, ImportApiResponse, ChunkError, Operation } from '@/types/import'

function operationToMethod(op: Operation): string {
  switch (op) {
    case 'create': return 'POST'
    case 'update': return 'PUT'
    case 'upsert': return 'POST'
    case 'delete': return 'DELETE'
  }
}

export async function POST(req: NextRequest): Promise<NextResponse<ImportApiResponse>> {
  const body: ImportRequest = await req.json()
  const { entityId, operation, rows, token } = body

  if (!entityId || !operation || !rows || !token) {
    return NextResponse.json({ success: false, error: 'Missing required fields' }, { status: 400 })
  }

  await connectDB()

  const entityConfig = await EntityConfigModel.findById(entityId).lean()
  if (!entityConfig) {
    return NextResponse.json({ success: false, error: 'Entity not found. It may have been deleted.' }, { status: 404 })
  }

  if (!entityConfig.operations.includes(operation)) {
    return NextResponse.json({ success: false, error: `Operation "${operation}" is not allowed for this entity.` }, { status: 400 })
  }

  const settings = await Settings.findOne({ key: 'global' })
  if (!settings?.baseUrl) {
    return NextResponse.json({ success: false, error: 'Backend base URL is not configured. Set it in Settings.' }, { status: 400 })
  }

  const startedAt = new Date()
  const chunks = chunk(rows, entityConfig.chunkSize)
  const method = operationToMethod(operation)

  let successRows = 0
  let failedRows = 0
  const errors: ChunkError[] = []
  const createdIds: string[] = []

  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i]
    try {
      const payload = operation === 'delete'
        ? { [entityConfig.upsertKey]: c.map(r => r[entityConfig.upsertKey]) }
        : c

      const { status, data } = await backendRequest(
        settings.baseUrl,
        entityConfig.endpoint,
        method,
        payload,
        token
      )

      if (status >= 200 && status < 300) {
        successRows += c.length
        const d = data as Record<string, unknown>
        if (d && Array.isArray(d.ids)) createdIds.push(...(d.ids as string[]))
        if (d && typeof d.id === 'string') createdIds.push(d.id)
      } else {
        failedRows += c.length
        errors.push({ chunkIndex: i, message: `HTTP ${status}`, status })
        break
      }
    } catch (err) {
      if (err instanceof UnauthorizedError) {
        return NextResponse.json({ success: false, error: 'unauthorized' }, { status: 401 })
      }
      failedRows += c.length
      errors.push({ chunkIndex: i, message: err instanceof Error ? err.message : 'Unknown error' })
      break
    }
  }

  const completedAt = new Date()
  const runStatus = failedRows === 0 ? 'success' : successRows === 0 ? 'failed' : 'partial'

  const historyDoc = await ImportHistory.create({
    entity:      entityConfig.label,
    entityId:    String(entityConfig._id),
    operation,
    totalRows:   rows.length,
    successRows,
    failedRows,
    status:      runStatus,
    startedAt,
    completedAt,
    errors,
  })

  const snapshot = await ImportSnapshot.create({
    importId:  String(historyDoc._id),
    entity:    entityConfig.label,
    entityId:  String(entityConfig._id),
    operation,
    payload:   rows,
    createdIds,
    createdAt: startedAt,
  })

  await ImportHistory.findByIdAndUpdate(historyDoc._id, { snapshotId: String(snapshot._id) })

  return NextResponse.json({
    success: true,
    result: {
      historyId:   String(historyDoc._id),
      totalRows:   rows.length,
      successRows,
      failedRows,
      errors,
    },
  })
}
