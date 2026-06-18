import { NextResponse } from 'next/server'
import { connectDB } from '@/lib/mongo'
import { ImportHistory } from '@/models/ImportHistory'

export async function GET() {
  await connectDB()
  const records = await ImportHistory.find({})
    .sort({ startedAt: -1 })
    .limit(100)
    .lean()
  return NextResponse.json({ records })
}
