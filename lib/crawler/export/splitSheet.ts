// Server only. Writes one logical export sheet, splitting it across numbered worksheets so no
// worksheet exceeds the per-sheet row limit (Export Safety guardrails).
import type { PreviewColumn } from '@/types/crawl'
import { sanitizeCell, uniqueSheetName } from './sanitize'
import type { Row } from './sheetModel'
import type ExcelJS from 'exceljs'

/**
 * Writes one logical sheet, continuing in "Name (2)", "Name (3)"… every `maxRowsPerSheet` data
 * rows (each part repeats the header). Records each part's row count (header included) in the manifest.
 */
export async function writeSplitSheet(
  wb: ExcelJS.stream.xlsx.WorkbookWriter, baseName: string, cols: PreviewColumn[], rows: AsyncIterable<Row>,
  used: Set<string>, manifest: Map<string, number>, maxRowsPerSheet: number
): Promise<void> {
  let part = 0
  let ws: ExcelJS.Worksheet | null = null
  let name = ''
  let n = 0
  const open = () => {
    part++
    name = uniqueSheetName(part === 1 ? baseName : `${baseName} (${part})`, used)
    ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] })
    ws.columns = cols.map(c => ({ header: c.label, key: c.key, width: widthFor(c.kind, c.label) }))
    ws.getRow(1).font = { bold: true }
    n = 1
  }
  const close = () => {
    ws!.commit()
    manifest.set(name, n)
  }
  open()
  for await (const row of rows) {
    if (n - 1 >= maxRowsPerSheet) {
      close()
      open()
    }
    ws!.addRow(sanitizeRow(row)).commit()
    n++
  }
  close()
}

export function sanitizeRow(row: Row): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(row)) out[k] = sanitizeCell(v)
  return out
}

export function widthFor(kind: string | undefined, label: string): number {
  if (kind === 'url') return 50
  if (kind === 'date') return 22
  if (kind === 'number' || kind === 'bool') return Math.max(10, label.length + 2)
  if (label === 'Text' || label === 'Value' || label === 'Data') return 80
  return Math.max(14, Math.min(40, label.length + 4))
}

