// ── Shared types for the video editor ────────────────────────────────

export type Panel =
  | 'trim'
  | 'crop'
  | 'captions'
  | 'overlay'
  | 'compress'
  | 'poster'
  | 'export'

export type ResolutionPreset = '1080p' | '720p' | '480p' | 'original'
export type AspectRatio = 'free' | '16:9' | '9:16' | '4:3' | '1:1'
export type SubtitleMode = 'sidecar' | 'embedded' | 'burned'
export type PositionOption = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'

export interface VideoMeta {
  durationSec: number
  width: number
  height: number
  name: string
  /** Rotation in degrees detected from stream metadata (0 / 90 / 180 / 270) */
  detectedRotation: 0 | 90 | 180 | 270
}

export interface LogoState {
  file: File
  /** Object-URL for preview; revoked when logo changes or component unmounts */
  url: string
  /** Horizontal centre of logo as percentage of video width (0–100) */
  xPercent: number
  /** Vertical centre of logo as percentage of video height (0–100) */
  yPercent: number
  /** Logo display width as percentage of video width (5–40) */
  widthPercent: number
  /** Opacity 0–1 */
  opacity: number
}

export const ASPECT_RATIO_VALUES: Record<AspectRatio, number | undefined> = {
  free: undefined,
  '16:9': 16 / 9,
  '9:16': 9 / 16,
  '4:3': 4 / 3,
  '1:1': 1,
}

export const RESOLUTION_PRESETS: Record<
  ResolutionPreset,
  { label: string; height: number | null; crf: number }
> = {
  '1080p': { label: '1080p — H.264 CRF 23', height: 1080, crf: 23 },
  '720p': { label: '720p — CRF 25', height: 720, crf: 25 },
  '480p': { label: '480p — CRF 27', height: 480, crf: 27 },
  original: { label: 'Original resolution', height: null, crf: 23 },
}

export const PANELS: { id: Panel; icon: string; label: string }[] = [
  { id: 'trim', icon: '✂️', label: 'Trim' },
  { id: 'crop', icon: '⬜', label: 'Crop frame' },
  { id: 'captions', icon: '📄', label: 'Captions' },
  { id: 'overlay', icon: '🖼', label: 'Overlay & branding' },
  { id: 'compress', icon: '🗜', label: 'Compress' },
  { id: 'poster', icon: '🖼️', label: 'Poster / thumbnail' },
  { id: 'export', icon: '⬇', label: 'Export' },
]
