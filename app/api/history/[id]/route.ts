import { NextRequest, NextResponse } from 'next/server'
import { connectDB } from '@/lib/mongo'
import { ImportHistory } from '@/models/ImportHistory'
import { ImportSnapshot } from '@/models/ImportSnapshot'

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  await connectDB()

  const history = await ImportHistory.findById(params.id).lean()
  if (!history) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }

  const snapshot = history.snapshotId
    ? await ImportSnapshot.findById(history.snapshotId).lean()
    : null

  return NextResponse.json({ history, snapshot })
}
