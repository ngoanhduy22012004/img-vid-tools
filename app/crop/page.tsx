'use client'
import { useState, useRef, useCallback, useEffect } from 'react'
import ReactCrop, { type Crop, type PixelCrop, centerCrop, makeAspectCrop } from 'react-image-crop'
import { styled, alpha } from '@mui/material'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import TextField from '@mui/material/TextField'
import FormControlLabel from '@mui/material/FormControlLabel'
import Checkbox from '@mui/material/Checkbox'
import Divider from '@mui/material/Divider'
import Navbar from '../components/Navbar'
import DropZone from '../components/DropZone'

// ── Styled components ──────────────────────────────────────────────

const Main = styled(Box)({
  maxWidth: 1280,
  margin: '0 auto',
  padding: '36px 24px 60px',
})

const Workspace = styled(Box)(({ theme }) => ({
  display: 'grid',
  gridTemplateColumns: '280px 1fr',
  gap: 24,
  alignItems: 'start',
  [theme.breakpoints.down('md')]: { gridTemplateColumns: '1fr' },
}))

const Sidebar = styled(Box)(({ theme }) => ({
  background: theme.palette.background.paper,
  borderRadius: theme.shape.borderRadius,
  boxShadow: `0 4px 24px ${alpha(theme.palette.primary.main, 0.10)}`,
  padding: '24px 20px',
  display: 'flex',
  flexDirection: 'column',
  gap: 20,
}))

const SectionLabel = styled(Typography)(({ theme }) => ({
  fontSize: 11,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.8px',
  color: theme.palette.text.disabled,
  paddingBottom: 6,
}))

const InputGrid = styled(Box)({
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 8,
})

const ApplyButton = styled(Button)(({ theme }) => ({
  width: '100%',
  padding: '9px 16px',
  background: theme.palette.primary.light,
  color: theme.palette.primary.main,
  border: `1.5px solid ${theme.palette.primary.main}`,
  borderRadius: theme.shape.borderRadius,
  fontSize: 13,
  fontWeight: 600,
  '&:hover': {
    background: theme.palette.primary.main,
    color: '#fff',
  },
}))

const FormatRow = styled(Box)({ display: 'flex', gap: 6, flexWrap: 'wrap' as const })

const FormatButton = styled(Button, {
  shouldForwardProp: (p) => p !== 'active',
})<{ active?: boolean }>(({ theme, active }) => ({
  padding: '6px 14px',
  borderRadius: 200,
  border: `1.5px solid ${active ? theme.palette.primary.main : theme.palette.divider}`,
  fontSize: 12,
  fontWeight: 700,
  minWidth: 'unset',
  background: active ? theme.palette.primary.main : theme.palette.background.default,
  color: active ? '#fff' : theme.palette.text.secondary,
  '&:hover': {
    background: active ? theme.palette.primary.dark : theme.palette.primary.light,
    borderColor: theme.palette.primary.main,
    color: active ? '#fff' : theme.palette.primary.main,
  },
}))

const DownloadButton = styled(Button)(({ theme }) => ({
  width: '100%',
  padding: 12,
  background: theme.palette.primary.main,
  color: '#fff',
  borderRadius: theme.shape.borderRadius,
  fontSize: 14,
  fontWeight: 600,
  '&:hover': { background: theme.palette.primary.dark },
  '&:disabled': { opacity: 0.5 },
}))

const ChangeButton = styled(Button)(({ theme }) => ({
  width: '100%',
  padding: 10,
  color: theme.palette.error.main,
  border: `1.5px solid ${theme.palette.error.main}`,
  borderRadius: theme.shape.borderRadius,
  fontSize: 13,
  fontWeight: 600,
  '&:hover': { background: alpha(theme.palette.error.main, 0.06) },
}))

const CropperWrap = styled(Box)(({ theme }) => ({
  borderRadius: theme.shape.borderRadius,
  overflow: 'hidden',
  background: '#1a1a2e',
  boxShadow: `0 4px 24px ${alpha(theme.palette.primary.main, 0.10)}`,
  display: 'flex',
  alignItems: 'flex-start',
  justifyContent: 'center',
  minHeight: 200,
  padding: 16,
  '& .ReactCrop__crop-selection': { borderColor: '#5B5CD6' },
  '& .ReactCrop__drag-handle::after': { backgroundColor: '#5B5CD6', borderColor: '#5B5CD6' },
}))

// ── Helpers ────────────────────────────────────────────────────────

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v))
}

async function getCroppedImg(img: HTMLImageElement, pixelCrop: PixelCrop, fmt: string): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = pixelCrop.width
  canvas.height = pixelCrop.height
  const ctx = canvas.getContext('2d')!
  const scaleX = img.naturalWidth / img.width
  const scaleY = img.naturalHeight / img.height
  ctx.drawImage(img, pixelCrop.x * scaleX, pixelCrop.y * scaleY, pixelCrop.width * scaleX, pixelCrop.height * scaleY, 0, 0, pixelCrop.width, pixelCrop.height)
  return new Promise((res) => canvas.toBlob((b) => res(b!), `image/${fmt}`))
}

function centerDefaultCrop(w: number, h: number): Crop {
  return centerCrop(makeAspectCrop({ unit: '%', width: 90 }, w / h, w, h), w, h)
}

const FORMAT_OPTIONS = ['png', 'jpeg', 'webp']

// ── Page ───────────────────────────────────────────────────────────

export default function CropPage() {
  const [src, setSrc] = useState<string | null>(null)
  const [fileName, setFileName] = useState('')
  const imgRef = useRef<HTMLImageElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [naturalSize, setNaturalSize] = useState({ w: 0, h: 0 })

  const [crop, setCrop] = useState<Crop>()
  const [completedCrop, setCompletedCrop] = useState<PixelCrop | null>(null)

  const [manualX, setManualX] = useState(0)
  const [manualY, setManualY] = useState(0)
  const [manualW, setManualW] = useState(0)
  const [manualH, setManualH] = useState(0)
  const [keepAspect, setKeepAspect] = useState(false)
  const aspectRef = useRef(1)

  const [outputFormat, setOutputFormat] = useState('png')
  const [downloading, setDownloading] = useState(false)

  const [isShiftPressed, setIsShiftPressed] = useState(false)
  const [shiftAspect, setShiftAspect] = useState<number | undefined>()

  const [displaySize, setDisplaySize] = useState({
    width: 0,
    height: 0,
  })

  const [cropOutputSize, setCropOutputSize] = useState({
    width: 0,
    height: 0,
  })

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Shift' && !isShiftPressed) {
        setIsShiftPressed(true)

        if (crop?.width && crop?.height) {
          setShiftAspect(crop.width / crop.height)
        }
      }
    }

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        setIsShiftPressed(false)
        setShiftAspect(undefined)
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    window.addEventListener('keyup', handleKeyUp)

    return () => {
      window.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('keyup', handleKeyUp)
    }
  }, [crop, isShiftPressed])

  const loadFile = (files: File[]) => {
    const file = files[0]
    setFileName(file.name.replace(/\.[^.]+$/, ''))
    if (src) URL.revokeObjectURL(src)
    setSrc(URL.createObjectURL(file))
    setCrop(undefined)
    setCompletedCrop(null)
  }

  const onImageLoad = useCallback((e: React.SyntheticEvent<HTMLImageElement>) => {
    const { naturalWidth: nw, naturalHeight: nh, width: w, height: h } = e.currentTarget
    setNaturalSize({ w: nw, h: nh })
    setDisplaySize({
      width: w,
      height: h,
    })
    aspectRef.current = w / h
    setCrop(centerDefaultCrop(w, h))
  }, [])

  const onCropChange = (c: Crop) => {
    setCrop(c)
    if (c.unit === 'px') {
      setManualX(Math.round(c.x)); setManualY(Math.round(c.y))
      setManualW(Math.round(c.width)); setManualH(Math.round(c.height))
    }
  }

  const onCropComplete = (c: PixelCrop) => {
    setCompletedCrop(c)

    const scaleX = naturalSize.w / displaySize.width
    const scaleY = naturalSize.h / displaySize.height

    setCropOutputSize({
      width: Math.round(c.width * scaleX),
      height: Math.round(c.height * scaleY),
    })
  }

  const applyManual = () => {
    const img = imgRef.current
    if (!img) return
    const x = clamp(manualX, 0, img.width - 1)
    const y = clamp(manualY, 0, img.height - 1)
    const w = clamp(manualW, 1, img.width - x)
    const h = clamp(manualH, 1, img.height - y)
    const c: Crop = { unit: 'px', x, y, width: w, height: h }
    setCrop(c)
    const scaleX = naturalSize.w / displaySize.width
    const scaleY = naturalSize.h / displaySize.height

    setCropOutputSize({
      width: Math.round(w * scaleX),
      height: Math.round(h * scaleY),
    })
    setCompletedCrop({ unit: 'px', x, y, width: w, height: h })
    setManualX(x); setManualY(y); setManualW(w); setManualH(h)
  }

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') applyManual()
  }

  const handleManualW = (val: number) => {
    setManualW(val)
    if (keepAspect) setManualH(Math.round(val / aspectRef.current))
  }

  const handleManualH = (val: number) => {
    setManualH(val)
    if (keepAspect) setManualW(Math.round(val * aspectRef.current))
  }

  const download = async () => {
    if (!completedCrop || !imgRef.current) return
    setDownloading(true)
    try {
      const blob = await getCroppedImg(imgRef.current, completedCrop, outputFormat)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `${fileName}_cropped.${outputFormat === 'jpeg' ? 'jpg' : outputFormat}`
      a.click()
      URL.revokeObjectURL(url)
    } finally {
      setDownloading(false)
    }
  }

  return (
    <>
      <Navbar />
      <Main>
        <Box sx={{ mb: 4 }}>
          <Typography variant="h2" sx={{ fontSize: 32, mb: 0.75 }}>Crop Image</Typography>
          <Typography sx={{ fontSize: 14, color: 'text.disabled' }}>
            Drag handles to resize the crop area, or enter exact pixel values — press Enter to apply.
          </Typography>
        </Box>

        {!src ? (
          <Box sx={{ maxWidth: 560, mx: 'auto' }}>
            <DropZone onFiles={loadFile} />
          </Box>
        ) : (
          <Workspace>
            {/* ── Sidebar ── */}
            <Sidebar>
              {/* Image info */}
              <Box>
                <SectionLabel>Image info</SectionLabel>
                <Divider sx={{ mb: 1.5 }} />
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Typography sx={{ fontSize: 13, color: 'text.disabled' }}>Original</Typography>
                    <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{naturalSize.w} × {naturalSize.h}px</Typography>
                  </Box>
                  {completedCrop && (
                    <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Typography sx={{ fontSize: 13, color: 'text.disabled' }}>Crop output</Typography>
                      <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{cropOutputSize.width} × {cropOutputSize.height}px</Typography>
                    </Box>
                  )}
                </Box>
              </Box>

              {/* Position & Size */}
              <Box>
                <SectionLabel>Position &amp; Size</SectionLabel>
                <Divider sx={{ mb: 1.5 }} />
                <InputGrid onKeyDown={handleKeyDown}>
                  <TextField label="X (px)" type="number" size="small" value={manualX}
                    onChange={e => setManualX(Number(e.target.value))} />
                  <TextField label="Y (px)" type="number" size="small" value={manualY}
                    onChange={e => setManualY(Number(e.target.value))} />
                  <TextField label="Width (px)" type="number" size="small" value={manualW}
                    onChange={e => handleManualW(Number(e.target.value))} />
                  <TextField label="Height (px)" type="number" size="small" value={manualH}
                    onChange={e => handleManualH(Number(e.target.value))} />
                </InputGrid>
                <FormControlLabel
                  sx={{ mt: 1, '& .MuiFormControlLabel-label': { fontSize: 13 } }}
                  control={
                    <Checkbox size="small" checked={keepAspect}
                      onChange={e => {
                        setKeepAspect(e.target.checked)
                        if (e.target.checked && imgRef.current) aspectRef.current = imgRef.current.width / imgRef.current.height
                      }} />
                  }
                  label="Lock aspect ratio"
                />
                <ApplyButton onClick={applyManual} sx={{ mt: 1 }}>Apply values</ApplyButton>
              </Box>

              {/* Output format */}
              <Box>
                <SectionLabel>Output format</SectionLabel>
                <Divider sx={{ mb: 1.5 }} />
                <FormatRow>
                  {FORMAT_OPTIONS.map(f => (
                    <FormatButton key={f} active={outputFormat === f} onClick={() => setOutputFormat(f)}>
                      {f === 'jpeg' ? 'JPG' : f.toUpperCase()}
                    </FormatButton>
                  ))}
                </FormatRow>
              </Box>

              {/* Actions */}
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, mt: 0.5 }}>
                <DownloadButton onClick={download} disabled={!completedCrop || downloading}>
                  {downloading ? 'Processing…' : '⬇ Download cropped'}
                </DownloadButton>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={e => {
                    const files = Array.from(e.target.files ?? [])
                    if (files.length) loadFile(files)
                    e.target.value = ''
                  }}
                />
                <ChangeButton variant="outlined" onClick={() => fileInputRef.current?.click()}>
                  ✕ Change image
                </ChangeButton>
              </Box>
            </Sidebar>

            {/* ── Crop canvas ── */}
            <CropperWrap>
              <ReactCrop
                crop={crop}
                onChange={onCropChange}
                onComplete={onCropComplete}
                aspect={keepAspect ? (manualW > 0 && manualH > 0 ? manualW / manualH : undefined) : shiftAspect}
                minWidth={10}
                minHeight={10}
                style={{ maxWidth: '100%' }}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  ref={imgRef}
                  src={src}
                  alt="crop source"
                  onLoad={onImageLoad}
                  style={{ maxWidth: '100%', maxHeight: 580, display: 'block' }}
                />
              </ReactCrop>
            </CropperWrap>
          </Workspace>
        )}
      </Main>
    </>
  )
}
