import type { VideoMeta } from './videoEditorTypes'

// ── Crop validation ───────────────────────────────────────────────────

export interface CropValues {
  enabled: boolean
  x: number
  y: number
  w: number
  h: number
}

export function validateCrop(crop: CropValues, meta: VideoMeta): string | null {
  if (!crop.enabled) return null
  if (crop.x < 0) return 'Crop X must be ≥ 0.'
  if (crop.y < 0) return 'Crop Y must be ≥ 0.'
  if (crop.w <= 0) return 'Crop width must be > 0.'
  if (crop.h <= 0) return 'Crop height must be > 0.'
  if (crop.x + crop.w > meta.width)
    return `Crop right edge (${crop.x + crop.w}px) exceeds video width (${meta.width}px).`
  if (crop.y + crop.h > meta.height)
    return `Crop bottom edge (${crop.y + crop.h}px) exceeds video height (${meta.height}px).`
  return null
}

// ── Filename validation ───────────────────────────────────────────────

// Characters forbidden on Windows, macOS, and Linux filesystems
const INVALID_CHARS = /[<>:"/\\|?*\x00-\x1f]/

export function sanitizeFilename(name: string): string {
  return name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.\./g, '_')
    .trim()
    .slice(0, 200) || 'output'
}

export function validateFilename(name: string): string | null {
  if (!name.trim()) return 'Filename cannot be empty.'
  if (INVALID_CHARS.test(name)) return 'Filename contains invalid characters (< > : " / \\ | ? *).'
  if (/\.\./.test(name)) return 'Filename cannot contain "..".'
  return null
}

// ── File size warnings ────────────────────────────────────────────────

const MB = 1024 * 1024

export function getFileSizeWarning(bytes: number): string | null {
  if (bytes > 1024 * MB)
    return 'File exceeds 1 GB. FFmpeg.wasm may exhaust browser memory. Consider a smaller file.'
  if (bytes > 500 * MB)
    return 'File exceeds 500 MB. Processing will be slow and may fail in memory-constrained environments.'
  return null
}
