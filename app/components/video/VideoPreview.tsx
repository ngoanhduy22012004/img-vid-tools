'use client'
import { useEffect, useRef, useCallback, RefObject } from 'react'
import { Box } from '@mui/material'
import Cropper from 'react-easy-crop'
import type { Area, Point } from 'react-easy-crop'
import { useVideoEditor } from './VideoEditorContext'

// ── Logo drag ─────────────────────────────────────────────────────────

function LogoOverlay({containerRef}: {containerRef: RefObject<HTMLDivElement | null>}) {
  const { logo, setLogoPosition } = useVideoEditor()
  const dragging = useRef(false)
  const startRef = useRef({ mouseX: 0, mouseY: 0, xPct: 0, yPct: 0 })
  const boxRef = useRef<HTMLDivElement>(null)

  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!logo) return
      e.preventDefault()
      dragging.current = true
      startRef.current = {
        mouseX: e.clientX,
        mouseY: e.clientY,
        xPct: logo.xPercent,
        yPct: logo.yPercent,
      }
    },
    [logo],
  )

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const rect = containerRef.current?.getBoundingClientRect()

      if (!dragging.current || !rect) return

      const previewW = rect.width
      const previewH = rect.height
      const dx = e.clientX - startRef.current.mouseX
      const dy = e.clientY - startRef.current.mouseY
      const newX = Math.max(0, Math.min(100, startRef.current.xPct + (dx / previewW) * 100))
      const newY = Math.max(0, Math.min(100, startRef.current.yPct + (dy / previewH) * 100))
      setLogoPosition(newX, newY)
    }
    const onUp = () => { dragging.current = false }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
    return () => {
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
  }, [containerRef, setLogoPosition])

  if (!logo) return null

  return (
    <Box
      ref={boxRef}
      onMouseDown={onMouseDown}
      sx={{
        position: 'absolute',
        left: `${logo.xPercent}%`,
        top: `${logo.yPercent}%`,
        width: `${logo.widthPercent}%`,
        cursor: 'move',
        userSelect: 'none',
        opacity: logo.opacity,
        zIndex: 10,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logo.url} alt="logo overlay" style={{ width: '100%', display: 'block', pointerEvents: 'none' }} />
    </Box>
  )
}

// ── Caption track ─────────────────────────────────────────────────────

function CaptionTrack({
  videoRef,
}: {
  videoRef: RefObject<HTMLVideoElement | null>
}) {
  const { captionBlobUrl, subtitleMode } = useVideoEditor()

  useEffect(() => {
    const videoEl = videoRef.current

    if (!videoEl) return

    Array.from(
      videoEl.querySelectorAll('track[data-editor]')
    ).forEach((t) => t.remove())

    if (!captionBlobUrl || subtitleMode !== 'sidecar') return

    const track = document.createElement('track')
    track.setAttribute('data-editor', '1')
    track.kind = 'subtitles'
    track.label = 'Captions'
    track.srclang = 'en'
    track.src = captionBlobUrl
    track.default = true

    videoEl.appendChild(track)
  }, [videoRef, captionBlobUrl, subtitleMode])

  return null
}

// ── Trim constraint ───────────────────────────────────────────────────


function useTrimConstraint(
  videoRef: RefObject<HTMLVideoElement | null>,
) {
  const { trimIn, trimOut } = useVideoEditor()

  useEffect(() => {
    const videoEl = videoRef.current

    if (!videoEl) return

    const onTime = () => {
      if (videoEl.currentTime < trimIn) {
        videoEl.currentTime = trimIn
      }

      if (videoEl.currentTime > trimOut) {
        videoEl.pause()
        videoEl.currentTime = trimIn
      }
    }

    videoEl.addEventListener('timeupdate', onTime)

    return () => {
      videoEl.removeEventListener('timeupdate', onTime)
    }
  }, [videoRef, trimIn, trimOut])
}

// ── Main VideoPreview ─────────────────────────────────────────────────

export default function VideoPreview() {
  const {
    videoUrl, meta, activePanel,
    cropEnabled, cropCrop, setCropCrop, cropZoom, setCropZoom, cropAspect, setCropXYWH,
    captionBlobUrl, subtitleMode,
    videoRef,
    posterCanvasRef,
  } = useVideoEditor()

  const containerRef = useRef<HTMLDivElement>(null)

  // Enforce trim constraints on the live video element
  useTrimConstraint(videoRef)

  // Compute preview container dimensions (maintain 16:9 aspect for the preview box)
  const ASPECT = meta ? meta.width / meta.height : 16 / 9

  const onCropComplete = useCallback(
    (_croppedArea: Area, croppedAreaPixels: Area) => {
      setCropXYWH(
        Math.round(croppedAreaPixels.x),
        Math.round(croppedAreaPixels.y),
        Math.round(croppedAreaPixels.width),
        Math.round(croppedAreaPixels.height),
      )
    },
    [setCropXYWH],
  )

  const aspectRatioValue =
    cropAspect === 'free' ? undefined :
    cropAspect === '16:9' ? 16 / 9 :
    cropAspect === '9:16' ? 9 / 16 :
    cropAspect === '4:3' ? 4 / 3 :
    1 // 1:1

  if (!videoUrl) {
    return (
      <Box
        sx={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: '#0a0a0a',
          color: '#555',
          fontSize: 14,
        }}
      >
        Upload a video to preview it here
      </Box>
    )
  }

  const showCropper = activePanel === 'crop' && cropEnabled

  return (
    <Box
      ref={containerRef}
      sx={{
        flex: 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        bgcolor: '#0a0a0a',
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      {/* Constrain to container width / height while maintaining aspect */}
      <Box
        sx={{
          position: 'relative',
          width: '100%',
          maxWidth: `calc(100vh * ${ASPECT})`,
          aspectRatio: `${ASPECT}`,
        }}
      >
        {showCropper ? (
          <Box sx={{ position: 'absolute', inset: 0 }}>
            <Cropper
              video={videoUrl}
              crop={cropCrop as Point}
              zoom={cropZoom}
              aspect={aspectRatioValue}
              onCropChange={setCropCrop}
              onZoomChange={setCropZoom}
              onCropComplete={onCropComplete}
              style={{
                containerStyle: { background: '#000' },
              }}
            />
          </Box>
        ) : (
          <Box sx={{ position: 'absolute', inset: 0, overflow: 'hidden' }}>
            { }
            <video
              ref={videoRef}
              src={videoUrl}
              controls
              style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
              aria-label={meta?.name ?? 'Video preview'}
            >
              {captionBlobUrl && subtitleMode === 'sidecar' && (
                <track
                  kind="subtitles"
                  label="Captions"
                  srcLang="en"
                  src={captionBlobUrl}
                  default
                />
              )}
            </video>

            {/* Logo overlay */}
            <LogoOverlay containerRef={containerRef}/>

            <CaptionTrack videoRef={videoRef} />
          </Box>
        )}
      </Box>

      {/* Hidden canvas for poster capture */}
      <canvas ref={posterCanvasRef} style={{ display: 'none' }} aria-hidden="true" />
    </Box>
  )
}
