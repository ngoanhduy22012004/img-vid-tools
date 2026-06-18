import { NextRequest, NextResponse } from 'next/server'
import { connectDB } from '@/lib/mongo'
import { Settings } from '@/models/Settings'

export async function GET() {
  await connectDB()
  const doc = await Settings.findOne({ key: 'global' })
  return NextResponse.json({ baseUrl: doc?.baseUrl ?? '' })
}

export async function POST(req: NextRequest) {
  const { baseUrl } = await req.json()
  if (typeof baseUrl !== 'string') {
    return NextResponse.json({ error: 'baseUrl must be a string' }, { status: 400 })
  }

  await connectDB()
  await Settings.findOneAndUpdate(
    { key: 'global' },
    { baseUrl },
    { upsert: true, new: true }
  )
  return NextResponse.json({ ok: true })
}
