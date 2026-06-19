// Runs in the browser — parses CSV, XLSX, and JSON files into row arrays.
import * as XLSX from 'xlsx'

export type ParsedRow = Record<string, unknown>

export class ParseError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ParseError'
  }
}

export async function parseFile(file: File): Promise<ParsedRow[]> {
  const ext = file.name.split('.').pop()?.toLowerCase()

  if (ext === 'json') return parseJSON(file)
  if (ext === 'csv') return parseSpreadsheet(file)
  if (ext === 'xlsx' || ext === 'xls') return parseSpreadsheet(file)

  throw new ParseError(`Unsupported file type: .${ext}. Use CSV, XLSX, or JSON.`)
}

async function parseJSON(file: File): Promise<ParsedRow[]> {
  const text = await file.text()
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new ParseError('Invalid JSON file.')
  }
  if (!Array.isArray(data)) throw new ParseError('JSON must be an array of objects.')
  if (data.length === 0) throw new ParseError('File contains no rows.')
  return data as ParsedRow[]
}

async function parseSpreadsheet(file: File): Promise<ParsedRow[]> {
  const buffer = await file.arrayBuffer()
  let workbook: XLSX.WorkBook
  try {
    workbook = XLSX.read(buffer, { type: 'array', raw: false, cellDates: true })
  } catch {
    throw new ParseError('Could not read spreadsheet file.')
  }
  const sheetName = workbook.SheetNames[0]
  if (!sheetName) throw new ParseError('Spreadsheet has no sheets.')
  const sheet = workbook.Sheets[sheetName]
  const rows = XLSX.utils.sheet_to_json<ParsedRow>(sheet, { defval: '' })
  if (rows.length === 0) throw new ParseError('Sheet contains no rows.')
  return rows
}
