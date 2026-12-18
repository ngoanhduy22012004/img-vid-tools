// Server only. Dependency-free integrity check for a written .xlsx (Export Safety: "validate the
// workbook before making it available"). Reads the zip central directory, inflates every entry
// as a stream while checking CRC-32 and size, maps sheet names via workbook.xml + its rels, and
// counts <row> elements per worksheet. Constant memory apart from the two small XML parts.
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import zlib from 'node:zlib'
import { Transform, type TransformCallback } from 'node:stream'
import { pipeline } from 'node:stream/promises'

interface ZipEntry {
  name: string
  method: number
  crc: number
  compressedSize: number
  size: number
  localOffset: number
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

function crcUpdate(crc: number, buf: Buffer): number {
  let c = crc ^ 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

async function readCentralDirectory(fh: fsp.FileHandle, fileSize: number): Promise<ZipEntry[]> {
  const tailLen = Math.min(fileSize, 22 + 0xffff)
  const tail = Buffer.alloc(tailLen)
  await fh.read(tail, 0, tailLen, fileSize - tailLen)
  let eocd = -1
  for (let i = tailLen - 22; i >= 0; i--) {
    if (tail.readUInt32LE(i) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('not a zip file (no end of central directory)')
  const count = tail.readUInt16LE(eocd + 10)
  const cdSize = tail.readUInt32LE(eocd + 12)
  const cdOffset = tail.readUInt32LE(eocd + 16)
  if (count === 0xffff || cdOffset === 0xffffffff) throw new Error('zip64 archives are not expected for exports')
  if (cdOffset + cdSize > fileSize) throw new Error('central directory out of bounds')

  const cd = Buffer.alloc(cdSize)
  await fh.read(cd, 0, cdSize, cdOffset)
  const entries: ZipEntry[] = []
  let p = 0
  for (let i = 0; i < count; i++) {
    if (cd.readUInt32LE(p) !== 0x02014b50) throw new Error('corrupt central directory')
    const nameLen = cd.readUInt16LE(p + 28)
    const extraLen = cd.readUInt16LE(p + 30)
    const commentLen = cd.readUInt16LE(p + 32)
    entries.push({
      method: cd.readUInt16LE(p + 10),
      crc: cd.readUInt32LE(p + 16),
      compressedSize: cd.readUInt32LE(p + 20),
      size: cd.readUInt32LE(p + 24),
      localOffset: cd.readUInt32LE(p + 42),
      name: cd.toString('utf8', p + 46, p + 46 + nameLen).replace(/^\/+/, ''),
    })
    p += 46 + nameLen + extraLen + commentLen
  }
  return entries
}

/** Streams one entry's uncompressed bytes through `sink`, verifying CRC-32 and size. */
async function streamEntry(filePath: string, fh: fsp.FileHandle, e: ZipEntry, sink: (chunk: Buffer) => void): Promise<void> {
  const lh = Buffer.alloc(30)
  await fh.read(lh, 0, 30, e.localOffset)
  if (lh.readUInt32LE(0) !== 0x04034b50) throw new Error(`bad local header for ${e.name}`)
  const dataStart = e.localOffset + 30 + lh.readUInt16LE(26) + lh.readUInt16LE(28)
  if (e.method !== 0 && e.method !== 8) throw new Error(`unsupported compression for ${e.name}`)

  let crc = 0
  let size = 0
  const check = new Transform({
    transform(chunk: Buffer, _enc, cb: TransformCallback) {
      crc = crcUpdate(crc, chunk)
      size += chunk.length
      sink(chunk)
      cb()
    },
  })
  if (e.compressedSize === 0) {
    if (e.size !== 0 || e.crc !== 0) throw new Error(`empty data for ${e.name}`)
    return
  }
  const src = fs.createReadStream(filePath, { start: dataStart, end: dataStart + e.compressedSize - 1 })
  if (e.method === 8) await pipeline(src, zlib.createInflateRaw(), check)
  else await pipeline(src, check)
  if (size !== e.size) throw new Error(`size mismatch for ${e.name}`)
  if (crc !== e.crc) throw new Error(`CRC mismatch for ${e.name}`)
}

const decodeXml = (s: string) =>
  s.replace(/&(lt|gt|quot|apos|amp|#\d+|#x[0-9a-f]+);/gi, (m, ent: string) => {
    const k = ent.toLowerCase()
    if (k === 'lt') return '<'
    if (k === 'gt') return '>'
    if (k === 'quot') return '"'
    if (k === 'apos') return "'"
    if (k === 'amp') return '&'
    const cp = k.startsWith('#x') ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10)
    return Number.isFinite(cp) ? String.fromCodePoint(cp) : m
  })

const attr = (tag: string, name: string): string | undefined => {
  const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag)
  return m ? decodeXml(m[1]) : undefined
}

/** Counts `<row ` / `<row>` start tags across chunk boundaries. */
function rowCounter() {
  let count = 0
  let carry = ''
  return {
    push(chunk: Buffer) {
      const s = carry + chunk.toString('latin1')
      let i = s.indexOf('<row')
      while (i !== -1 && i + 4 < s.length) {
        const next = s[i + 4]
        if (next === ' ' || next === '>' || next === '/') count++
        i = s.indexOf('<row', i + 4)
      }
      carry = s.slice(-4)
    },
    get count() { return count },
  }
}

/** Returns worksheet name → number of rows, after verifying every zip entry. */
export async function readXlsxManifest(filePath: string): Promise<Map<string, number>> {
  const fh = await fsp.open(filePath, 'r')
  try {
    const { size: fileSize } = await fh.stat()
    const entries = await readCentralDirectory(fh, fileSize)
    const byName = new Map(entries.map(e => [e.name, e]))

    const readText = async (name: string): Promise<string> => {
      const e = byName.get(name)
      if (!e) throw new Error(`missing ${name}`)
      const parts: Buffer[] = []
      await streamEntry(filePath, fh, e, c => parts.push(c))
      return Buffer.concat(parts).toString('utf8')
    }

    const workbookXml = await readText('xl/workbook.xml')
    const relsXml = await readText('xl/_rels/workbook.xml.rels')
    const targets = new Map<string, string>()
    for (const m of relsXml.matchAll(/<Relationship\b[^>]*>/g)) {
      const id = attr(m[0], 'Id')
      const target = attr(m[0], 'Target')
      if (id && target) targets.set(id, target.startsWith('/') ? target.slice(1) : `xl/${target}`)
    }

    const sheetPaths = new Map<string, string>()
    for (const m of workbookXml.matchAll(/<sheet\b[^>]*>/g)) {
      const name = attr(m[0], 'name')
      const rid = attr(m[0], 'r:id')
      const target = rid ? targets.get(rid) : undefined
      if (!name || !target) throw new Error('workbook.xml references a sheet without a target')
      if (!byName.has(target)) throw new Error(`missing worksheet part ${target}`)
      sheetPaths.set(target, name)
    }

    const result = new Map<string, number>()
    for (const e of entries) {
      const sheetName = sheetPaths.get(e.name)
      if (sheetName === undefined) {
        // Not a worksheet: still verify it inflates and matches its CRC.
        if (e.name !== 'xl/workbook.xml' && e.name !== 'xl/_rels/workbook.xml.rels') await streamEntry(filePath, fh, e, () => undefined)
        continue
      }
      const counter = rowCounter()
      await streamEntry(filePath, fh, e, c => counter.push(c))
      result.set(sheetName, counter.count)
    }
    return result
  } finally {
    await fh.close()
  }
}
