// Server only. Streaming XLSX export with limits and an integrity check before the file
// is made available (Export Safety guardrails).
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { createHash } from 'node:crypto'
import ExcelJS from 'exceljs'
import { connectDB } from '@/lib/mongo'
import { CrawlExport } from '@/models/CrawlExport'
import { CrawlJob, type ICrawlJob } from '@/models/CrawlJob'
import type { SheetKey } from '@/types/crawl'
import { EXPORT, dataDir } from '../config'
import { columnsFor, iterateSheetRows, iterateTables, listSheets, SHEET_LABEL, SHEET_ORDER, SensitiveUnavailableError } from '../export/sheetModel'
import { sanitizeCell, uniqueSheetName } from '../export/sanitize'
import { readXlsxManifest } from '../export/xlsxVerify'
import { writeSplitSheet } from '../export/splitSheet'
import type { ExportTask } from '../queue/JobQueue'

class ExportLimitError extends Error {}

export function exportsDir(): string {
  return path.resolve(dataDir(), 'exports')
}

export async function runExport(task: ExportTask): Promise<void> {
  await connectDB()
  const exp = await CrawlExport.findOneAndUpdate(
    { _id: task.exportId, status: { $in: ['queued', 'running'] } },
    { $set: { status: 'running' } },
    { new: true }
  )
  if (!exp) return
  const job = await CrawlJob.findById(exp.jobId)
  if (!job) {
    await CrawlExport.updateOne({ _id: exp._id }, { $set: { status: 'failed', error: 'Job no longer exists' } })
    return
  }

  await fsp.mkdir(exportsDir(), { recursive: true })
  const filePath = path.join(exportsDir(), `${String(exp._id)}.xlsx`)
  try {
    const manifest = await writeWorkbook(job, exp.sheets, exp.includeSensitive, filePath)
    await CrawlExport.updateOne({ _id: exp._id }, { $set: { status: 'validating', filePath } })

    const stat = await fsp.stat(filePath)
    if (stat.size > EXPORT.maxFileBytes) throw new ExportLimitError(`File would be ${(stat.size / 1048576).toFixed(1)} MB (limit ${EXPORT.maxFileBytes / 1048576} MB). Deselect some sheets.`)
    await validateWorkbook(filePath, manifest)
    const sha256 = await hashFile(filePath)

    await CrawlExport.updateOne(
      { _id: exp._id },
      { $set: { status: 'ready', sizeBytes: stat.size, sha256, rowCounts: Object.fromEntries(manifest), filePath } }
    )
  } catch (err) {
    await fsp.rm(filePath, { force: true }).catch(() => undefined)
    const safe = err instanceof ExportLimitError || err instanceof SensitiveUnavailableError
      ? err.message
      : 'Export failed (see server logs)'
    console.error(`[crawl:export:${String(exp._id)}]`, (err as Error).message)
    await CrawlExport.updateOne({ _id: exp._id }, { $set: { status: 'failed', error: safe }, $unset: { filePath: '' } })
  }
}

/** Writes the workbook; returns sheet name → rows written (header + data rows). */
async function writeWorkbook(job: ICrawlJob, sheets: SheetKey[], includeSensitive: boolean, filePath: string): Promise<Map<string, number>> {
  const available = await listSheets(job)
  const wanted = SHEET_ORDER.filter(k => sheets.includes(k) && available.some(a => a.key === k))

  // Limits are checked before writing anything.
  const totalRows = available.filter(a => wanted.includes(a.key)).reduce((s, a) => s + a.rowCount, 0)
  if (totalRows > EXPORT.maxRows) throw new ExportLimitError(`Export has ${totalRows} rows (limit ${EXPORT.maxRows}). Deselect some sheets.`)
  const tableCount = wanted.includes('tables') ? available.find(a => a.key === 'tables')?.tableCount ?? 0 : 0
  // Large sheets continue in "Name (2)"…, so each counts as several worksheets.
  const otherSheets = available
    .filter(a => a.key !== 'tables' && wanted.includes(a.key))
    .reduce((n, a) => n + Math.max(1, Math.ceil(a.rowCount / EXPORT.maxRowsPerSheet)), 0)
  if (otherSheets >= EXPORT.maxWorksheets) throw new ExportLimitError(`Export needs ${otherSheets} worksheets (limit ${EXPORT.maxWorksheets}). Deselect some sheets.`)
  const tableSheetBudget = Math.max(0, EXPORT.maxWorksheets - otherSheets - 1)

  const manifest = new Map<string, number>()
  const used = new Set<string>()
  const wb = new ExcelJS.stream.xlsx.WorkbookWriter({ filename: filePath, useStyles: true, useSharedStrings: false })
  wb.creator = 'Image Tools — Crawl to Excel'
  wb.created = new Date()

  for (const key of wanted) {
    if (key === 'tables') {
      await writeTables(wb, job, includeSensitive, tableCount, tableSheetBudget, used, manifest)
      continue
    }
    const cols = await columnsFor(job, key)
    await writeSplitSheet(wb, SHEET_LABEL[key], cols, iterateSheetRows(job, key, includeSensitive), used, manifest, EXPORT.maxRowsPerSheet)
  }
  await wb.commit()
  return manifest
}

async function writeTables(
  wb: ExcelJS.stream.xlsx.WorkbookWriter, job: ICrawlJob, includeSensitive: boolean, tableCount: number,
  budget: number, used: Set<string>, manifest: Map<string, number>
) {
  const individual = tableCount <= budget ? tableCount : budget
  let overflow: ExcelJS.Worksheet | null = null
  let overflowName = ''
  let overflowRows = 0
  for await (const t of iterateTables(job, includeSensitive)) {
    if (t.index < individual) {
      const name = uniqueSheetName(`Table ${t.index + 1}${t.caption ? ' ' + t.caption : ''}`, used)
      const ws = wb.addWorksheet(name)
      // Source attribution above the table (no blank rows: keeps row counts verifiable).
      ws.addRow(['Source URL', sanitizeCell(t.sourceUrl)]).commit()
      ws.addRow(['Fetched At', t.fetchedAt]).commit()
      if (t.caption) ws.addRow(['Caption', sanitizeCell(t.caption)]).commit()
      const header = ws.addRow(t.header.map(h => sanitizeCell(h)))
      header.font = { bold: true }
      header.commit()
      for (const r of t.rows) ws.addRow(r.map(v => sanitizeCell(v))).commit()
      ws.commit()
      manifest.set(name, 3 + (t.caption ? 1 : 0) + t.rows.length)
      continue
    }
    if (!overflow) {
      overflowName = uniqueSheetName('More tables', used)
      overflow = wb.addWorksheet(overflowName)
      const h = overflow.addRow(['Table #', 'Source URL', 'Fetched At', 'Caption', 'Row #', 'Values…'])
      h.font = { bold: true }
      h.commit()
      overflowRows = 1
    }
    overflow.addRow([t.index + 1, sanitizeCell(t.sourceUrl), t.fetchedAt, sanitizeCell(t.caption), 0, ...t.header.map(h => sanitizeCell(h))]).commit()
    overflowRows++
    t.rows.forEach((r, i) => {
      overflow!.addRow([t.index + 1, sanitizeCell(t.sourceUrl), t.fetchedAt, sanitizeCell(t.caption), i + 1, ...r.map(v => sanitizeCell(v))]).commit()
      overflowRows++
    })
  }
  if (overflow) {
    overflow.commit()
    manifest.set(overflowName, overflowRows)
  }
}

/** Re-read the written file (zip CRCs, sheet names, row counts) and compare with the manifest. */
async function validateWorkbook(filePath: string, manifest: Map<string, number>): Promise<void> {
  let seen: Map<string, number>
  try {
    seen = await readXlsxManifest(filePath)
  } catch (err) {
    throw new Error(`Integrity check failed: ${(err as Error).message}`)
  }
  if (seen.size !== manifest.size) throw new Error(`Integrity check failed: ${seen.size} worksheets read, ${manifest.size} written`)
  for (const [name, count] of manifest) {
    const got = seen.get(name)
    if (got === undefined) throw new Error(`Integrity check failed: worksheet "${name}" missing`)
    if (got !== count) throw new Error(`Integrity check failed for "${name}": ${got} rows read, ${count} written`)
  }
}

function hashFile(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha256')
    fs.createReadStream(filePath).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject)
  })
}
