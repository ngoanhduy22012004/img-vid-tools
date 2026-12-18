// Server only. Aggregations for the data-quality report and metrics.
import { CrawlRecord } from '@/models/CrawlRecord'
import { CrawlPage } from '@/models/CrawlPage'
import type { QualityReport, RecordType } from '@/types/crawl'
import { buildQualityReport, type TypeAggregate } from '../process/quality'
import { QUALITY } from '../config'

export async function computeQuality(jobId: string, runNo: number, anomalies: string[]): Promise<QualityReport> {
  const groups = await CrawlRecord.aggregate<{
    _id: RecordType; total: number; valid: number; malformed: number; duplicate: number; filled: number; expected: number
  }>([
    { $match: { jobId, runNo } },
    {
      $group: {
        _id: '$type',
        total: { $sum: 1 },
        valid: { $sum: { $cond: ['$valid', 1, 0] } },
        malformed: { $sum: { $cond: [{ $and: ['$valid', { $gt: [{ $size: '$issues' }, 0] }] }, 1, 0] } },
        duplicate: { $sum: { $max: [0, { $subtract: [{ $size: '$seenOn' }, 1] }] } },
        filled: { $sum: '$filled' },
        expected: { $sum: '$expected' },
      },
    },
  ])
  const missing = await CrawlRecord.aggregate<{ _id: { t: RecordType; f: string }; n: number }>([
    { $match: { jobId, runNo } },
    { $unwind: '$missing' },
    { $group: { _id: { t: '$type', f: '$missing' }, n: { $sum: 1 } } },
    { $sort: { n: -1 } },
    { $limit: 200 },
  ])
  const aggs: TypeAggregate[] = groups.map(g => ({
    type: g._id, total: g.total, valid: g.valid, malformed: g.malformed, duplicate: g.duplicate, filled: g.filled, expected: g.expected,
    missingFields: missing.filter(m => m._id.t === g._id).slice(0, 20).map(m => ({ field: m._id.f, count: m.n })),
  }))
  const [structureChangedPages, failedPages, totalPages] = await Promise.all([
    CrawlPage.countDocuments({ jobId, runNo, structureChanged: true }),
    CrawlPage.countDocuments({ jobId, runNo, outcome: { $in: ['failed', 'restricted'] } }),
    CrawlPage.countDocuments({ jobId, runNo }),
  ])
  return buildQualityReport(aggs, { threshold: QUALITY.completenessThreshold, structureChangedPages, anomalies, failedPages, totalPages })
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]
}
