import { NextRequest, NextResponse } from 'next/server'
import { connectDB } from '@/lib/mongo'
import { EntityConfigModel } from '@/models/EntityConfig'

export async function GET() {
  await connectDB()
  const entities = await EntityConfigModel.find({}).sort({ label: 1 }).lean()
  return NextResponse.json({ entities })
}

export async function POST(req: NextRequest) {
  const body = await req.json()
  const { label, endpoint, operations, upsertKey, chunkSize, fields } = body

  if (!label || !endpoint || !operations?.length || !upsertKey || !fields?.length) {
    return NextResponse.json({ error: 'Missing required fields' }, { status: 400 })
  }

  await connectDB()

  const existing = await EntityConfigModel.findOne({ label })
  if (existing) {
    return NextResponse.json({ error: `An entity named "${label}" already exists` }, { status: 409 })
  }

  const doc = await EntityConfigModel.create({ label, endpoint, operations, upsertKey, chunkSize: chunkSize ?? 100, fields })
  return NextResponse.json({ entity: doc }, { status: 201 })
}
