// Pure data-quality report builder.
import type { QualityReport, QualityTypeStats, QualityVerdict, RecordType } from '@/types/crawl'

export interface TypeAggregate {
  type: RecordType
  total: number
  valid: number
  malformed: number
  duplicate: number
  filled: number
  expected: number
  missingFields: { field: string; count: number }[]
}

export function buildQualityReport(
  aggs: TypeAggregate[],
  opts: { threshold: number; structureChangedPages: number; anomalies: string[]; failedPages: number; totalPages: number }
): QualityReport {
  const byType: QualityTypeStats[] = aggs.map(a => ({
    type: a.type,
    total: a.total,
    valid: a.valid,
    invalid: a.total - a.valid,
    duplicate: a.duplicate,
    malformed: a.malformed,
    missingFields: a.missingFields,
    completeness: a.expected > 0 ? Math.round((a.filled / a.expected) * 1000) / 1000 : 1,
  }))

  const anomalies = [...opts.anomalies]
  let verdict: QualityVerdict = 'pass'
  const degrade = (v: QualityVerdict) => {
    if (v === 'fail' || (v === 'warn' && verdict === 'pass')) verdict = v
  }

  for (const t of byType) {
    if (t.completeness < opts.threshold) {
      degrade('warn')
      anomalies.push(`${t.type}: completeness ${(t.completeness * 100).toFixed(1)}% is below ${(opts.threshold * 100).toFixed(0)}%`)
    }
    if (t.total > 0 && t.invalid / t.total > 0.2) {
      degrade('warn')
      anomalies.push(`${t.type}: ${t.invalid} of ${t.total} records failed validation`)
    }
  }
  const totalRecords = byType.reduce((s, t) => s + t.total, 0)
  if (opts.totalPages > 0 && totalRecords === 0) {
    degrade('fail')
    anomalies.push('No records were extracted')
  }
  if (opts.totalPages > 0 && opts.failedPages / opts.totalPages > 0.5) {
    degrade('fail')
    anomalies.push(`${opts.failedPages} of ${opts.totalPages} pages failed`)
  }
  if (opts.structureChangedPages > 0) {
    degrade('warn')
    anomalies.push(`${opts.structureChangedPages} page(s) changed structure since the previous run`)
  }
  if (opts.anomalies.length) degrade('warn')

  return {
    generatedAt: new Date().toISOString(),
    verdict,
    threshold: opts.threshold,
    byType,
    structureChangedPages: opts.structureChangedPages,
    anomalies: Array.from(new Set(anomalies)),
  }
}

/** Rolling records-per-page anomaly check. */
export function isRecordDropAnomaly(history: number[], current: number, dropRatio: number, warmup: number): boolean {
  if (history.length < warmup) return false
  const avg = history.reduce((s, n) => s + n, 0) / history.length
  if (avg < 2) return false
  return current < avg * (1 - dropRatio)
}
