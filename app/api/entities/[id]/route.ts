import { NextRequest, NextResponse } from 'next/server'
import { connectDB } from '@/lib/mongo'
import { EntityConfigModel } from '@/models/EntityConfig'

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  await connectDB()
  const entity = await EntityConfigModel.findById(params.id).lean()
  if (!entity) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ entity })
}

export async function PUT(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  const body = await req.json()
  const { label, endpoint, operations, upsertKey, chunkSize, fields } = body

  if (!label || !endpoint || !operations?.length || !upsertKey || !fields?.length) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  await connectDB()

  // Prevent duplicate label on a different document
  const conflict = await EntityConfigModel.findOne({ label, _id: { $ne: params.id } })
  if (conflict) {
    return NextResponse.json({ error: `Another entity named "${label}" already exists` }, { status: 409 })
  }

  const updated = await EntityConfigModel.findByIdAndUpdate(
    params.id,
    { label, endpoint, operations, upsertKey, chunkSize, fields },
    { new: true }
  )
  if (!updated) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ entity: updated })
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  await connectDB()
  const deleted = await EntityConfigModel.findByIdAndDelete(params.id)
  if (!deleted) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  return NextResponse.json({ ok: true })
}
