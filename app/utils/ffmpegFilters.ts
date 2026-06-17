import type { LogoState, PositionOption, ResolutionPreset, SubtitleMode, VideoMeta } from './videoEditorTypes'
import { RESOLUTION_PRESETS } from './videoEditorTypes'
import type { CropValues } from './validation'
import { escapeDrawtext, cuesToDrawtextFilters, parseVttCues } from './vttUtils'

// ── Logo file helpers ────────────────────────────────────────────────

export function getLogoFilename(file: File): string {
  const mimeMap: Record<string, string> = {
    'image/png': 'logo.png',
    'image/jpeg': 'logo.jpg',
    'image/jpg': 'logo.jpg',
    'image/webp': 'logo.webp',
    'image/gif': 'logo.gif',
  }
  if (mimeMap[file.type]) return mimeMap[file.type]
  const ext = file.name.split('.').pop()?.toLowerCase() ?? 'png'
  return `logo.${ext}`
}

// ── Text overlay position expressions ────────────────────────────────

function textPosExpr(pos: PositionOption): string {
  switch (pos) {
    case 'top-left':     return 'x=10:y=10'
    case 'top-right':    return 'x=w-tw-10:y=10'
    case 'bottom-left':  return 'x=10:y=h-th-10'
    case 'bottom-right': return 'x=w-tw-10:y=h-th-10'
  }
}

// ── Transpose filter for mobile rotation ─────────────────────────────

function transposeFilter(degrees: 0 | 90 | 180 | 270): string | null {
  switch (degrees) {
    case 90:  return 'transpose=1'             // 90° clockwise
    case 180: return 'hflip,vflip'             // 180°
    case 270: return 'transpose=2'             // 90° counter-clockwise
    default:  return null
  }
}

// ── Main FFmpeg args builder ──────────────────────────────────────────

export interface BuildArgsInput {
  meta: VideoMeta
  trimIn: number
  trimOut: number
  crop: CropValues
  rotation: 0 | 90 | 180 | 270
  overlayText: string
  textPosition: PositionOption
  logo: LogoState | null
  resolution: ResolutionPreset
  vttContent: string | null
  subtitleMode: SubtitleMode
}

export interface BuildArgsResult {
  args: string[]
  /** Extra files to write into the WASM FS: [fsName, File] */
  extraFiles: [string, File][]
}

export function buildFfmpegArgs(p: BuildArgsInput): BuildArgsResult {
  const preset = RESOLUTION_PRESETS[p.resolution]
  const extraFiles: [string, File][] = []
  const vfFilters: string[] = []

  // Effective dimensions after crop (used for drawtext position)
  // const outW = p.crop.enabled && p.crop.w > 0 ? p.crop.w : p.meta.width
  const outH = p.crop.enabled && p.crop.h > 0 ? p.crop.h : p.meta.height

  // 1. Auto-transpose for mobile rotation
  const tf = transposeFilter(p.rotation)
  if (tf) vfFilters.push(...tf.split(','))

  // 2. Crop
  if (p.crop.enabled && p.crop.w > 0 && p.crop.h > 0) {
    vfFilters.push(`crop=${p.crop.w}:${p.crop.h}:${p.crop.x}:${p.crop.y}`)
  }

  // 3. Scale
  if (preset.height !== null && outH > preset.height) {
    vfFilters.push(`scale=-2:${preset.height}`)
  }

  // 4. Text overlay
  if (p.overlayText.trim()) {
    const escaped = escapeDrawtext(p.overlayText)
    const pos = textPosExpr(p.textPosition)
    vfFilters.push(
      `drawtext=text='${escaped}':fontcolor=white:fontsize=24:box=1:boxcolor=black@0.5:boxborderw=5:${pos}`,
    )
  }

  // 5. Burned-in subtitles (drawtext per cue — no libass required)
  if (p.subtitleMode === 'burned' && p.vttContent) {
    const cues = parseVttCues(p.vttContent)
    vfFilters.push(...cuesToDrawtextFilters(cues))
  }

  // ── Build arg array ───────────────────────────────────────────────

  const args: string[] = []
  let inputCount = 0

  // Primary video input
  args.push('-i', 'input.mp4')
  inputCount++

  // Logo input
  let logoInputIdx: number | null = null
  if (p.logo) {
    const logoFn = getLogoFilename(p.logo.file)
    extraFiles.push([logoFn, p.logo.file])
    args.push('-i', logoFn)
    logoInputIdx = inputCount++
  }

  // Embedded subtitle input
  let vttInputIdx: number | null = null
  if (p.subtitleMode === 'embedded' && p.vttContent) {
    const vttFile = new File([p.vttContent], 'captions.vtt', { type: 'text/vtt' })
    extraFiles.push(['captions.vtt', vttFile])
    args.push('-i', 'captions.vtt')
    vttInputIdx = inputCount++
  }

  // Trim flags (placed after all inputs, before encoding args)
  if (p.trimIn > 0) args.push('-ss', p.trimIn.toFixed(3))
  if (p.trimOut < p.meta.durationSec) args.push('-to', p.trimOut.toFixed(3))

  // ── Video filter chain ────────────────────────────────────────────

  if (logoInputIdx !== null) {
    // Need filter_complex to combine vf + logo overlay
    const xExpr = `(W*${(p.logo!.xPercent / 100).toFixed(4)})`
    const yExpr = `(H*${(p.logo!.yPercent / 100).toFixed(4)})`
    const logoW  = `(W*${(p.logo!.widthPercent / 100).toFixed(4)})`
    const alphaFilter = p.logo!.opacity < 1
      ? `,format=rgba,colorchannelmixer=aa=${p.logo!.opacity.toFixed(2)}`
      : ''

    const scaledLogo = `[${logoInputIdx}:v]scale=${logoW}:-1${alphaFilter}[logo]`
    const baseLabel = vfFilters.length > 0 ? '[vbase]' : '[0:v]'
    const vfPart = vfFilters.length > 0 ? `[0:v]${vfFilters.join(',')}[vbase];` : ''
    const overlayPart = `${baseLabel}[logo]overlay=x=${xExpr}:y=${yExpr}[vout]`

    args.push('-filter_complex', `${vfPart}${scaledLogo};${overlayPart}`)
    args.push('-map', '[vout]')
    args.push('-map', '0:a?')
  } else if (vfFilters.length > 0) {
    args.push('-vf', vfFilters.join(','))
  }

  // Embedded subtitles mapping
  if (vttInputIdx !== null) {
    args.push('-map', `${vttInputIdx}:0`)
    args.push('-c:s', 'mov_text')
  }

  // Encoding
  args.push(
    '-c:v', 'libx264',
    '-crf', String(preset.crf),
    '-preset', 'fast',
    '-c:a', 'aac',
    '-b:a', '128k',
    '-movflags', '+faststart',
    // Strip rotation metadata — pixels are already physically corrected
    '-metadata:s:v:0', 'rotate=0',
  )

  args.push('output.mp4')

  return { args, extraFiles }
}
