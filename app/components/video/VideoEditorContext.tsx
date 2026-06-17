'use client'
import {
  createContext,
  useContext,
  useRef,
  useState,
  useCallback,
  useEffect,
  type ReactNode,
} from 'react'
import type {
  Panel,
  ResolutionPreset,
  AspectRatio,
  SubtitleMode,
  PositionOption,
  LogoState,
  VideoMeta,
} from '@/app/utils/videoEditorTypes'
import { ASPECT_RATIO_VALUES } from '@/app/utils/videoEditorTypes'
import { validateCrop, validateFilename, sanitizeFilename, getFileSizeWarning } from '@/app/utils/validation'
import { srtToVtt } from '@/app/utils/vttUtils'
import { buildFfmpegArgs } from '@/app/utils/ffmpegFilters'
import { buildSeoTxt } from '@/app/utils/seo'
import { useFFmpeg, detectVideoRotation } from '@/app/hooks/useFFmpeg'

// ── Time helpers ──────────────────────────────────────────────────────

export function secToMmss(s: number): string {
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}

export function mmssToSec(str: string): number {
  const parts = str.split(':')
  if (parts.length !== 2) return NaN
  const m = parseInt(parts[0], 10)
  const s = parseInt(parts[1], 10)
  if (isNaN(m) || isNaN(s)) return NaN
  return m * 60 + s
}

// ── Context shape ─────────────────────────────────────────────────────

export interface VideoEditorCtx {
  // Upload
  videoFile: File | null
  videoUrl: string | null
  meta: VideoMeta | null
  fileSizeWarning: string | null
  detectedRotation: 0 | 90 | 180 | 270
  loadVideo: (file: File) => void
  unloadVideo: () => void

  // Navigation
  activePanel: Panel
  setActivePanel: (p: Panel) => void

  // Trim
  trimIn: number
  trimOut: number
  setTrim: (inSec: number, outSec: number) => void

  // Crop
  cropEnabled: boolean
  setCropEnabled: (v: boolean) => void
  cropAspect: AspectRatio
  setCropAspect: (a: AspectRatio) => void
  cropCrop: { x: number; y: number }
  setCropCrop: (c: { x: number; y: number }) => void
  cropZoom: number
  setCropZoom: (z: number) => void
  cropX: number; cropY: number; cropW: number; cropH: number
  setCropXYWH: (x: number, y: number, w: number, h: number) => void
  cropError: string | null

  // Captions
  captionFile: File | null
  vttContent: string | null
  captionBlobUrl: string | null
  subtitleMode: SubtitleMode
  setSubtitleMode: (m: SubtitleMode) => void
  loadCaption: (file: File) => void
  clearCaption: () => void

  // Overlay
  overlayText: string
  setOverlayText: (t: string) => void
  textPosition: PositionOption
  setTextPosition: (p: PositionOption) => void
  logo: LogoState | null
  setLogo: (l: LogoState | null) => void
  setLogoPosition: (xPct: number, yPct: number) => void

  // Compress
  resolution: ResolutionPreset
  setResolution: (r: ResolutionPreset) => void

  // Poster
  posterDataUrl: string | null
  posterTimeStr: string
  capturePoster: () => void

  // Export
  outputName: string
  setOutputName: (n: string) => void
  outputNameError: string | null
  seoTitle: string
  setSeoTitle: (t: string) => void
  seoDescription: string
  setSeoDescription: (d: string) => void
  done: boolean

  // FFmpeg
  processing: boolean
  progressPct: number
  stage: string
  ffmpegError: string | null
  processVideo: () => Promise<void>
  cancelProcessing: () => void

  // Refs (for VideoPreview)
  videoRef: React.RefObject<HTMLVideoElement | null>
  posterCanvasRef: React.RefObject<HTMLCanvasElement | null>
}

const Ctx = createContext<VideoEditorCtx | null>(null)

export function useVideoEditor(): VideoEditorCtx {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error('useVideoEditor must be used inside VideoEditorProvider')
  return ctx
}

// ── Provider ─────────────────────────────────────────────────────────

export function VideoEditorProvider({ children }: { children: ReactNode }) {
  const ffmpeg = useFFmpeg()

  // Upload
  const [videoFile, setVideoFile] = useState<File | null>(null)
  const [videoUrl, setVideoUrl] = useState<string | null>(null)
  const [meta, setMeta] = useState<VideoMeta | null>(null)
  const [fileSizeWarning, setFileSizeWarning] = useState<string | null>(null)
  const [detectedRotation, setDetectedRotation] = useState<0 | 90 | 180 | 270>(0)

  // Navigation
  const [activePanel, setActivePanel] = useState<Panel>('trim')

  // Trim
  const [trimIn, setTrimIn] = useState(0)
  const [trimOut, setTrimOut] = useState(0)

  // Crop
  const [cropEnabled, setCropEnabled] = useState(false)
  const [cropAspect, setCropAspect] = useState<AspectRatio>('free')
  const [cropCrop, setCropCrop] = useState({ x: 0, y: 0 })
  const [cropZoom, setCropZoom] = useState(1)
  const [cropX, setCropX] = useState(0)
  const [cropY, setCropY] = useState(0)
  const [cropW, setCropW] = useState(0)
  const [cropH, setCropH] = useState(0)

  // Captions
  const [captionFile, setCaptionFile] = useState<File | null>(null)
  const [vttContent, setVttContent] = useState<string | null>(null)
  const [captionBlobUrl, setCaptionBlobUrl] = useState<string | null>(null)
  const [subtitleMode, setSubtitleMode] = useState<SubtitleMode>('sidecar')

  // Overlay
  const [overlayText, setOverlayText] = useState('')
  const [textPosition, setTextPosition] = useState<PositionOption>('bottom-left')
  const [logo, setLogoState] = useState<LogoState | null>(null)

  // Compress
  const [resolution, setResolution] = useState<ResolutionPreset>('original')

  // Poster
  const [posterDataUrl, setPosterDataUrl] = useState<string | null>(null)
  const [posterTimeStr, setPosterTimeStr] = useState('00:00')

  // Export
  const [outputName, setOutputNameRaw] = useState('')
  const [seoTitle, setSeoTitle] = useState('')
  const [seoDescription, setSeoDescription] = useState('')
  const [done, setDone] = useState(false)

  // Refs
  const videoRef = useRef<HTMLVideoElement>(null)
  const posterCanvasRef = useRef<HTMLCanvasElement>(null)

  // ── Derived / computed ──────────────────────────────────────────────

  const cropError =
    meta
      ? validateCrop(
          { enabled: cropEnabled, x: cropX, y: cropY, w: cropW, h: cropH },
          meta,
        )
      : null

  const outputNameError = validateFilename(outputName)

  // ── Caption blob URL lifecycle ──────────────────────────────────────

  useEffect(() => {
    if (!vttContent) { setCaptionBlobUrl(null); return }
    const blob = new Blob([vttContent], { type: 'text/vtt' })
    const url = URL.createObjectURL(blob)
    setCaptionBlobUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [vttContent])

  // ── Logo URL lifecycle ──────────────────────────────────────────────

  const setLogo = useCallback((l: LogoState | null) => {
    setLogoState((prev) => {
      if (prev?.url) URL.revokeObjectURL(prev.url)
      return l
    })
  }, [])

  useEffect(() => {
    return () => {
      if (logo?.url) URL.revokeObjectURL(logo.url)
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  // ── Video URL lifecycle ─────────────────────────────────────────────

  const loadVideo = useCallback((file: File) => {
    // Clean up previous
    setVideoUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return null })

    const warning = getFileSizeWarning(file.size)
    setFileSizeWarning(warning)

    const url = URL.createObjectURL(file)
    setVideoFile(file)
    setVideoUrl(url)
    setDone(false)
    setPosterDataUrl(null)
    setDetectedRotation(0)

    const vid = document.createElement('video')
    vid.preload = 'metadata'
    vid.src = url
    vid.onloadedmetadata = () => {
      const dur = vid.duration
      const baseName = file.name.replace(/\.[^.]+$/, '')
      setMeta({
        durationSec: dur,
        width: vid.videoWidth,
        height: vid.videoHeight,
        name: baseName,
        detectedRotation: 0,
      })
      setTrimIn(0)
      setTrimOut(dur)
      setCropW(vid.videoWidth)
      setCropH(vid.videoHeight)
      setCropX(0); setCropY(0)
      setCropCrop({ x: 0, y: 0 }); setCropZoom(1)
      setOutputNameRaw(sanitizeFilename(baseName) + '_edited')
      setSeoTitle(baseName)
      setActivePanel('trim')

      // Background rotation detection (fires async — updates meta when done)
      detectVideoRotation(file)
        .then((rot) => {
          setDetectedRotation(rot)
          setMeta((prev) => prev ? { ...prev, detectedRotation: rot } : prev)
        })
        .catch(() => {}) // non-fatal
    }
  }, [])

  const unloadVideo = useCallback(() => {
    setVideoUrl((prev) => { if (prev) URL.revokeObjectURL(prev); return null })
    setVideoFile(null)
    setMeta(null)
    setDone(false)
    setFileSizeWarning(null)
  }, [])

  // ── Trim ────────────────────────────────────────────────────────────

  const setTrim = useCallback((inSec: number, outSec: number) => {
    setTrimIn(inSec)
    setTrimOut(outSec)
  }, [])

  // ── Crop ────────────────────────────────────────────────────────────

  const setCropXYWH = useCallback((x: number, y: number, w: number, h: number) => {
    setCropX(x); setCropY(y); setCropW(w); setCropH(h)
  }, [])

  const handleSetCropAspect = useCallback((a: AspectRatio) => {
    setCropAspect(a)
    // Lock current W and auto-compute H when switching to a fixed ratio
    const ratio = ASPECT_RATIO_VALUES[a]
    if (ratio && cropW > 0) {
      const newH = Math.round(cropW / ratio)
      setCropH(newH)
    }
  }, [cropW])

  // ── Captions ────────────────────────────────────────────────────────

  const loadCaption = useCallback(async (file: File) => {
    setCaptionFile(file)
    const text = await file.text()
    setVttContent(file.name.toLowerCase().endsWith('.srt') ? srtToVtt(text) : text)
  }, [])

  const clearCaption = useCallback(() => {
    setCaptionFile(null)
    setVttContent(null)
  }, [])

  // ── Logo ─────────────────────────────────────────────────────────────

  const setLogoPosition = useCallback((xPct: number, yPct: number) => {
    setLogoState((prev) => prev ? { ...prev, xPercent: xPct, yPercent: yPct } : null)
  }, [])

  // ── Poster ──────────────────────────────────────────────────────────

  const capturePoster = useCallback(() => {
    const vid = videoRef.current
    const canvas = posterCanvasRef.current
    if (!vid || !canvas || !meta) return
    canvas.width = meta.width
    canvas.height = meta.height
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.drawImage(vid, 0, 0, meta.width, meta.height)
    setPosterDataUrl(canvas.toDataURL('image/jpeg', 0.92))
    setPosterTimeStr(secToMmss(vid.currentTime))
  }, [meta])

  // ── Output filename ──────────────────────────────────────────────────

  const setOutputName = useCallback((n: string) => setOutputNameRaw(n), [])

  // ── Process video ────────────────────────────────────────────────────

  const processVideo = useCallback(async () => {
    if (!videoFile || !meta) return
    if (outputNameError) return

    const { args, extraFiles } = buildFfmpegArgs({
      meta,
      trimIn,
      trimOut,
      crop: { enabled: cropEnabled, x: cropX, y: cropY, w: cropW, h: cropH },
      rotation: detectedRotation,
      overlayText,
      textPosition,
      logo,
      resolution,
      vttContent,
      subtitleMode,
    })

    const inputFiles: [string, File | Uint8Array][] = [
      ['input.mp4', videoFile],
      ...extraFiles,
    ]

    const output = await ffmpeg.run({ inputFiles, args, outputFile: 'output.mp4' })
    if (!output) return

    const today = new Date().toISOString().split('T')[0]
    const name = outputName || 'output'

    // Download video
    const videoBlob = new Blob([output as BlobPart], { type: 'video/mp4' })
    const videoObjectUrl = URL.createObjectURL(videoBlob)
    triggerDownload(videoObjectUrl, `${name}.mp4`)
    // Delay revoke so browser has time to start the download
    setTimeout(() => URL.revokeObjectURL(videoObjectUrl), 10_000)

    // Download VTT sidecar
    if (vttContent && subtitleMode === 'sidecar') {
      const u = URL.createObjectURL(new Blob([vttContent], { type: 'text/vtt' }))
      triggerDownload(u, `${name}.vtt`)
      setTimeout(() => URL.revokeObjectURL(u), 10_000)
    }

    // Download poster
    if (posterDataUrl) {
      triggerDownload(posterDataUrl, `${name}_poster.jpg`)
    }

    // Download SEO txt
    const seoTxt = buildSeoTxt({
      title: seoTitle,
      description: seoDescription,
      durationSec: trimOut - trimIn,
      outputName: name,
      today,
    })
    const seoUrl = URL.createObjectURL(new Blob([seoTxt], { type: 'text/plain' }))
    triggerDownload(seoUrl, `${name}_seo.txt`)
    setTimeout(() => URL.revokeObjectURL(seoUrl), 10_000)

    setDone(true)
  }, [
    videoFile, meta, outputNameError, outputName,
    trimIn, trimOut,
    cropEnabled, cropX, cropY, cropW, cropH,
    detectedRotation,
    overlayText, textPosition, logo,
    resolution, vttContent, subtitleMode,
    posterDataUrl, seoTitle, seoDescription,
    ffmpeg,
  ])

  function triggerDownload(url: string, filename: string) {
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
  }

  // ── Value ────────────────────────────────────────────────────────────

  const value: VideoEditorCtx = {
    videoFile, videoUrl, meta, fileSizeWarning, detectedRotation,
    loadVideo, unloadVideo,
    activePanel, setActivePanel,
    trimIn, trimOut, setTrim,
    cropEnabled, setCropEnabled,
    cropAspect, setCropAspect: handleSetCropAspect,
    cropCrop, setCropCrop,
    cropZoom, setCropZoom,
    cropX, cropY, cropW, cropH, setCropXYWH,
    cropError,
    captionFile, vttContent, captionBlobUrl,
    subtitleMode, setSubtitleMode,
    loadCaption, clearCaption,
    overlayText, setOverlayText,
    textPosition, setTextPosition,
    logo, setLogo, setLogoPosition,
    resolution, setResolution,
    posterDataUrl, posterTimeStr, capturePoster,
    outputName, setOutputName, outputNameError,
    seoTitle, setSeoTitle, seoDescription, setSeoDescription,
    done,
    processing: ffmpeg.processing,
    progressPct: ffmpeg.progressPct,
    stage: ffmpeg.stage,
    ffmpegError: ffmpeg.error,
    processVideo,
    cancelProcessing: ffmpeg.cancel,
    videoRef,
    posterCanvasRef,
  }

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}
