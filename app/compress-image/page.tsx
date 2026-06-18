'use client'
import { useState, useRef, useCallback } from 'react'
import { styled, alpha } from '@mui/material'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import Slider from '@mui/material/Slider'
import Divider from '@mui/material/Divider'
import LinearProgress from '@mui/material/LinearProgress'
import TextField from '@mui/material/TextField'
import Navbar from '../components/Navbar'
import DropZone from '../components/DropZone'

// ── Styled components ────────────────────────────────────────────────

const Main = styled(Box)({
  maxWidth: 1280,
  margin: '0 auto',
  padding: '36px 24px 60px',
})

const Layout = styled(Box)(({ theme }) => ({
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
  position: 'sticky',
  top: 80,
  [theme.breakpoints.down('md')]: { position: 'static' },
}))

const SectionLabel = styled(Typography)(({ theme }) => ({
  fontSize: 11,
  fontWeight: 700,
  textTransform: 'uppercase',
  letterSpacing: '0.8px',
  color: theme.palette.text.disabled,
  paddingBottom: 6,
}))

const ActionButton = styled(Button)(({ theme }) => ({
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

const OutlineButton = styled(Button)(({ theme }) => ({
  width: '100%',
  padding: 11,
  color: theme.palette.primary.main,
  border: `1.5px solid ${theme.palette.primary.main}`,
  borderRadius: theme.shape.borderRadius,
  fontSize: 13,
  fontWeight: 600,
  '&:hover': { background: theme.palette.primary.light },
}))

const ClearButton = styled(Button)(({ theme }) => ({
  width: '100%',
  padding: 10,
  color: theme.palette.error.main,
  border: `1.5px solid ${theme.palette.error.main}`,
  borderRadius: theme.shape.borderRadius,
  fontSize: 13,
  fontWeight: 600,
  '&:hover': { background: alpha(theme.palette.error.main, 0.06) },
  '&:disabled': { opacity: 0.4 },
}))

const FileRow = styled(Box, {
  shouldForwardProp: (p) => p !== 'status',
})<{ status: string }>(({ theme, status }) => ({
  display: 'flex',
  gap: 16,
  padding: '16px',
  background: theme.palette.background.paper,
  borderRadius: theme.shape.borderRadius,
  boxShadow: `0 2px 12px ${alpha(theme.palette.primary.main, 0.07)}`,
  borderLeft: `4px solid ${
    status === 'compressing' ? theme.palette.warning.main
    : status === 'done' ? theme.palette.success.main
    : status === 'error' ? theme.palette.error.main
    : theme.palette.divider
  }`,
  transition: 'border-color 0.2s',
  flexDirection: 'column',
}))

const Thumb = styled('img')({
  width: 80,
  height: 80,
  objectFit: 'cover',
  borderRadius: 6,
  flexShrink: 0,
  background: '#F5F7F9',
})

const Badge = styled(Box, {
  shouldForwardProp: (p) => p !== 'variant',
})<{ variant?: 'compressing' | 'done' | 'error' | 'default' }>(({ theme, variant }) => ({
  display: 'inline-block',
  padding: '5px 12px',
  borderRadius: 200,
  fontSize: 12,
  fontWeight: 600,
  userSelect: 'none',
  cursor: variant === 'done' ? 'pointer' : 'default',
  background:
    variant === 'compressing' ? '#FFF8E1'
    : variant === 'done' ? '#F0FFF4'
    : variant === 'error' ? '#FFF0F0'
    : theme.palette.background.default,
  color:
    variant === 'compressing' ? theme.palette.warning.main
    : variant === 'done' ? theme.palette.success.main
    : variant === 'error' ? theme.palette.error.main
    : theme.palette.text.disabled,
  border: variant === 'done' ? `1.5px solid ${theme.palette.success.main}` : 'none',
  '&:hover': variant === 'done' ? { background: '#d4f5dd' } : {},
}))

const RemoveBtn = styled('button')(({ theme }) => ({
  flexShrink: 0,
  width: 28,
  height: 28,
  borderRadius: '50%',
  border: 'none',
  background: 'transparent',
  color: theme.palette.text.disabled,
  fontSize: 14,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  cursor: 'pointer',
  '&:hover': { background: alpha(theme.palette.error.main, 0.08), color: theme.palette.error.main },
}))

const PreviewGrid = styled(Box)({
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 12,
})

const PreviewLabel = styled(Typography)(({ theme }) => ({
  fontSize: 11,
  fontWeight: 600,
  textTransform: 'uppercase',
  letterSpacing: '0.6px',
  color: theme.palette.text.disabled,
  marginBottom: 4,
}))

// ── Format config ────────────────────────────────────────────────────

type OutputFormat = 'original' | 'webp' | 'jpeg' | 'png' | 'avif'

interface FormatCfg { mime: string; ext: string; lossy: boolean; label: string }

const FORMAT_MAP: Record<Exclude<OutputFormat, 'original'>, FormatCfg> = {
  webp: { mime: 'image/webp', ext: 'webp', lossy: true,  label: 'WebP' },
  jpeg: { mime: 'image/jpeg', ext: 'jpg',  lossy: true,  label: 'JPG'  },
  png:  { mime: 'image/png',  ext: 'png',  lossy: false, label: 'PNG'  },
  avif: { mime: 'image/avif', ext: 'avif', lossy: true,  label: 'AVIF' },
}

const FORMATS: { value: OutputFormat; label: string }[] = [
  { value: 'original', label: 'Same as input' },
  { value: 'webp',     label: 'WebP' },
  { value: 'jpeg',     label: 'JPG'  },
  { value: 'png',      label: 'PNG'  },
  { value: 'avif',     label: 'AVIF' },
]

// Canvas toBlob only supports webp, jpeg, png (avif in some browsers).
// For unsupported input types fall back to webp.
const MIME_TO_FORMAT: Record<string, FormatCfg> = {
  'image/webp':  FORMAT_MAP.webp,
  'image/jpeg':  FORMAT_MAP.jpeg,
  'image/jpg':   FORMAT_MAP.jpeg,
  'image/png':   FORMAT_MAP.png,
  'image/avif':  FORMAT_MAP.avif,
}

function resolveFormat(outputFormat: OutputFormat, file: File): FormatCfg {
  if (outputFormat !== 'original') return FORMAT_MAP[outputFormat]
  return MIME_TO_FORMAT[file.type] ?? FORMAT_MAP.webp
}

// ── Types ────────────────────────────────────────────────────────────

type Status = 'pending' | 'compressing' | 'done' | 'error'
type Mode = 'quality' | 'target'

interface CompressItem {
  id: string
  file: File
  previewUrl: string
  status: Status
  error?: string
  // Compressing state
  binarySearchProgress?: number // 0–100 during binary search
  // Done state
  resultBlob?: Blob
  resultUrl?: string
  resultName?: string
  originalSize: number
  resultSize?: number
  qualityUsed?: number
}

// ── Helpers ──────────────────────────────────────────────────────────

function uid() { return Math.random().toString(36).slice(2) }

function fmtSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  return `${(bytes / 1024).toFixed(1)} KB`
}

function savings(original: number, result: number): string {
  const pct = ((original - result) / original) * 100
  return pct > 0 ? `-${pct.toFixed(1)}%` : `+${Math.abs(pct).toFixed(1)}%`
}

async function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => { URL.revokeObjectURL(url); resolve(img) }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not load image')) }
    img.src = url
  })
}

function drawToCanvas(img: HTMLImageElement, maxWidth: number | null): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  let w = img.naturalWidth
  let h = img.naturalHeight
  if (maxWidth && w > maxWidth) {
    h = Math.round((h / w) * maxWidth)
    w = maxWidth
  }
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.drawImage(img, 0, 0, w, h)
  return canvas
}

function canvasToBlob(canvas: HTMLCanvasElement, quality: number, mime: string): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => b ? resolve(b) : reject(new Error('Canvas export failed')),
      mime,
      quality / 100,
    )
  )
}

// Binary search for quality that hits a target file size (±5% tolerance)
async function compressToTarget(
  canvas: HTMLCanvasElement,
  targetKB: number,
  mime: string,
  onProgress: (pct: number) => void,
): Promise<{ blob: Blob; quality: number }> {
  const targetBytes = targetKB * 1024
  let lo = 1, hi = 100, bestBlob: Blob | null = null, bestQ = 80
  const ITERATIONS = 8

  for (let i = 0; i < ITERATIONS; i++) {
    const mid = Math.round((lo + hi) / 2)
    onProgress(Math.round(((i + 1) / ITERATIONS) * 100))
    const blob = await canvasToBlob(canvas, mid, mime)
    if (blob.size <= targetBytes) {
      bestBlob = blob
      bestQ = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
    if (lo > hi) break
  }

  // If no quality produced a small enough result, use the lowest tried
  if (!bestBlob) {
    bestBlob = await canvasToBlob(canvas, 1, mime)
    bestQ = 1
  }

  onProgress(100)
  return { blob: bestBlob, quality: bestQ }
}

const MAX_WIDTH_OPTIONS = [
  { label: 'Original', value: null },
  { label: '1920 px', value: 1920 },
  { label: '1280 px', value: 1280 },
  { label: '800 px', value: 800 },
  { label: '400 px', value: 400 },
]

// ── Page ─────────────────────────────────────────────────────────────

export default function CompressImagePage() {
  const [items, setItems] = useState<CompressItem[]>([])
  const [outputFormat, setOutputFormat] = useState<OutputFormat>('original')
  const [mode, setMode] = useState<Mode>('quality')
  const [quality, setQuality] = useState(80)
  const [maxWidth, setMaxWidth] = useState<number | null>(null)
  const [customWidth, setCustomWidth] = useState('')
  const [targetKB, setTargetKB] = useState('')
  const [compressing, setCompressing] = useState(false)
  const abortRef = useRef(false)

  // For sidebar UI (quality label, PNG notice): use a representative format.
  // When "original" is selected we show lossy controls (most inputs are lossy).
  const sidebarFmt: FormatCfg = outputFormat === 'original'
    ? FORMAT_MAP.webp
    : FORMAT_MAP[outputFormat]
  const sidebarIsLossy = outputFormat === 'original' ? true : sidebarFmt.lossy

  const effectiveMaxWidth: number | null = customWidth
    ? (parseInt(customWidth, 10) || null)
    : maxWidth

  const addFiles = useCallback((files: File[]) => {
    const imageFiles = files.filter(f => f.type.startsWith('image/'))
    setItems(prev => [
      ...prev,
      ...imageFiles.map(f => ({
        id: uid(),
        file: f,
        previewUrl: URL.createObjectURL(f),
        status: 'pending' as Status,
        originalSize: f.size,
      })),
    ])
  }, [])

  const removeItem = (id: string) => {
    setItems(prev => {
      const item = prev.find(i => i.id === id)
      if (item) {
        URL.revokeObjectURL(item.previewUrl)
        if (item.resultUrl) URL.revokeObjectURL(item.resultUrl)
      }
      return prev.filter(i => i.id !== id)
    })
  }

  const clearAll = () => {
    items.forEach(i => {
      URL.revokeObjectURL(i.previewUrl)
      if (i.resultUrl) URL.revokeObjectURL(i.resultUrl)
    })
    setItems([])
  }

  const updateItem = (id: string, patch: Partial<CompressItem>) =>
    setItems(prev => prev.map(i => i.id === id ? { ...i, ...patch } : i))

  const compressAll = async () => {
    if (!items.length) return
    abortRef.current = false
    setCompressing(true)

    for (const item of items) {
      if (abortRef.current) break
      if (item.status === 'done') continue

      updateItem(item.id, { status: 'compressing', binarySearchProgress: 0 })

      try {
        const img = await loadImage(item.file)
        const canvas = drawToCanvas(img, effectiveMaxWidth)

        const fmt = resolveFormat(outputFormat, item.file)

        let blob: Blob
        let qualityUsed: number

        if (!fmt.lossy) {
          // PNG is lossless — quality param is ignored by canvas, just encode directly
          blob = await canvasToBlob(canvas, 100, fmt.mime)
          qualityUsed = 100
        } else if (mode === 'target' && targetKB) {
          const kb = parseFloat(targetKB)
          if (!isNaN(kb) && kb > 0) {
            const result = await compressToTarget(
              canvas,
              kb,
              fmt.mime,
              (pct) => updateItem(item.id, { binarySearchProgress: pct }),
            )
            blob = result.blob
            qualityUsed = result.quality
          } else {
            blob = await canvasToBlob(canvas, quality, fmt.mime)
            qualityUsed = quality
          }
        } else {
          blob = await canvasToBlob(canvas, quality, fmt.mime)
          qualityUsed = quality
        }

        const resultUrl = URL.createObjectURL(blob)
        const resultName = `${item.file.name.replace(/\.[^.]+$/, '')}.${fmt.ext}`

        updateItem(item.id, {
          status: 'done',
          resultBlob: blob,
          resultUrl,
          resultName,
          resultSize: blob.size,
          qualityUsed,
          binarySearchProgress: undefined,
        })
      } catch (e) {
        updateItem(item.id, {
          status: 'error',
          error: (e as Error).message,
          binarySearchProgress: undefined,
        })
      }
    }

    setCompressing(false)
  }

  const downloadOne = (item: CompressItem) => {
    if (!item.resultBlob || !item.resultName) return
    const url = URL.createObjectURL(item.resultBlob)
    const a = document.createElement('a')
    a.href = url; a.download = item.resultName; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }

  const downloadAll = async () => {
    const done = items.filter(i => i.status === 'done' && i.resultBlob)
    if (!done.length) return
    if (done.length === 1) { downloadOne(done[0]); return }
    const { default: JSZip } = await import('jszip')
    const zip = new JSZip()
    done.forEach(item => zip.file(item.resultName!, item.resultBlob!))
    const blob = await zip.generateAsync({ type: 'blob' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = 'compressed_images.zip'; a.click()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
  }

  const doneCount = items.filter(i => i.status === 'done').length
  const totalSavedBytes = items
    .filter(i => i.status === 'done' && i.resultSize !== undefined)
    .reduce((acc, i) => acc + i.originalSize - (i.resultSize ?? 0), 0)

  return (
    <>
      <Navbar />
      <Main>
        <Box sx={{ mb: 4 }}>
          <Typography variant="h2" sx={{ fontSize: 32, mb: 0.75 }}>Compress Images</Typography>
          <Typography sx={{ fontSize: 14, color: 'text.disabled' }}>
            Optimise images for the web — reduce size, strip metadata, export as WebP, JPG, PNG or AVIF. All in your browser.
          </Typography>
        </Box>

        <Layout>
          {/* ── Sidebar ── */}
          <Sidebar>

            {/* Output format */}
            <Box>
              <SectionLabel>Output format</SectionLabel>
              <Divider sx={{ mb: 1.5 }} />
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                {FORMATS.map(f => (
                  <Button
                    key={f.value}
                    size="small"
                    variant={outputFormat === f.value ? 'contained' : 'outlined'}
                    onClick={() => setOutputFormat(f.value)}
                    sx={{ fontSize: 12, fontWeight: 700, textTransform: 'none' }}
                  >
                    {f.label}
                  </Button>
                ))}
              </Box>
            </Box>

            {/* Mode toggle */}
            <Box>
              <SectionLabel>Compression mode</SectionLabel>
              <Divider sx={{ mb: 1.5 }} />
              <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                {(['quality', 'target'] as Mode[]).map(m => (
                  <Button
                    key={m}
                    size="small"
                    variant={mode === m ? 'contained' : 'outlined'}
                    onClick={() => setMode(m)}
                    sx={{ fontSize: 12, fontWeight: 700, textTransform: 'none' }}
                  >
                    {m === 'quality' ? 'Quality' : 'Target size'}
                  </Button>
                ))}
              </Box>
            </Box>

            {/* Quality / target controls — hidden for lossless formats */}
            {!sidebarIsLossy ? (
              <Box sx={{ p: 1.5, bgcolor: 'action.hover', borderRadius: 1 }}>
                <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>
                  PNG is lossless — quality settings do not apply. Resize below to reduce file size.
                </Typography>
              </Box>
            ) : (
              <>
                {/* Quality slider */}
                {mode === 'quality' && (
                  <Box>
                    <SectionLabel>{sidebarFmt.label} quality: {quality}%</SectionLabel>
                    <Divider sx={{ mb: 1.5 }} />
                    <Slider
                      min={1} max={100} step={1} value={quality}
                      onChange={(_, v) => setQuality(v as number)}
                      sx={{ color: 'primary.main' }}
                    />
                    <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Typography sx={{ fontSize: 11, color: 'text.disabled' }}>Smallest</Typography>
                      <Typography sx={{ fontSize: 11, color: 'text.disabled' }}>Best quality</Typography>
                    </Box>
                  </Box>
                )}

                {/* Target size input */}
                {mode === 'target' && (
                  <Box>
                    <SectionLabel>Target file size</SectionLabel>
                    <Divider sx={{ mb: 1.5 }} />
                    <TextField
                      label="Max size (KB)"
                      type="number"
                      size="small"
                      fullWidth
                      value={targetKB}
                      onChange={e => setTargetKB(e.target.value)}
                      slotProps={{ htmlInput: { min: 1 } }}
                      helperText="Quality is binary-searched to hit this target"
                    />
                  </Box>
                )}
              </>
            )}

            {/* Resolution */}
            <Box>
              <SectionLabel>Max width (resize)</SectionLabel>
              <Divider sx={{ mb: 1.5 }} />
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, mb: 1.5 }}>
                {MAX_WIDTH_OPTIONS.map(opt => (
                  <Box
                    key={String(opt.value)}
                    component="button"
                    onClick={() => { setMaxWidth(opt.value); setCustomWidth('') }}
                    sx={{
                      border: '1.5px solid',
                      borderColor: maxWidth === opt.value && !customWidth ? 'primary.main' : 'divider',
                      bgcolor: maxWidth === opt.value && !customWidth ? 'primary.light' : 'background.default',
                      color: maxWidth === opt.value && !customWidth ? 'primary.main' : 'text.secondary',
                      borderRadius: 1,
                      px: 1.5,
                      py: 0.75,
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: 'pointer',
                      textAlign: 'left',
                      fontFamily: 'inherit',
                      '&:hover': { borderColor: 'primary.main', color: 'primary.main' },
                    }}
                  >
                    {opt.label}
                  </Box>
                ))}
              </Box>
              <TextField
                label="Custom width (px)"
                type="number"
                size="small"
                fullWidth
                value={customWidth}
                onChange={e => { setCustomWidth(e.target.value); setMaxWidth(null) }}
                slotProps={{ htmlInput: { min: 1 } }}
                placeholder="e.g. 600"
              />
              <Typography sx={{ fontSize: 11, color: 'text.disabled', mt: 0.75 }}>
                Height scales automatically. Leave blank to keep original size.
              </Typography>
            </Box>

            {/* Summary */}
            <Box>
              <SectionLabel>Summary</SectionLabel>
              <Divider sx={{ mb: 1.5 }} />
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                {[
                  { label: 'Total', value: items.length, color: 'text.secondary' },
                  { label: 'Done', value: doneCount, color: 'success.main' },
                  { label: 'Error', value: items.filter(i => i.status === 'error').length, color: 'error.main' },
                ].map(row => (
                  <Box key={row.label} sx={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Typography sx={{ fontSize: 13, color: row.color }}>{row.label}</Typography>
                    <Typography sx={{ fontSize: 13, fontWeight: 600, color: row.color }}>{row.value}</Typography>
                  </Box>
                ))}
                {totalSavedBytes > 0 && (
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.5 }}>
                    <Typography sx={{ fontSize: 13, color: 'success.main' }}>Total saved</Typography>
                    <Typography sx={{ fontSize: 13, fontWeight: 600, color: 'success.main' }}>
                      {fmtSize(totalSavedBytes)}
                    </Typography>
                  </Box>
                )}
              </Box>
            </Box>

            {/* Actions */}
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
              <ActionButton onClick={compressAll} disabled={compressing || !items.length}>
                {compressing ? 'Compressing…' : `⚡ Compress${items.length ? ` (${items.length})` : ' all'}`}
              </ActionButton>
              {doneCount > 0 && (
                <OutlineButton variant="outlined" onClick={downloadAll}>
                  ⬇ Download {doneCount > 1 ? `all (${doneCount}) as ZIP` : 'result'}
                </OutlineButton>
              )}
              {items.length > 0 && (
                <ClearButton variant="outlined" onClick={clearAll} disabled={compressing}>
                  ✕ Clear all
                </ClearButton>
              )}
            </Box>

          </Sidebar>

          {/* ── File list ── */}
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
            <DropZone onFiles={addFiles} multiple label="Drop images here or click to add" />

            {items.map(item => (
              <FileRow key={item.id} status={item.status}>

                {/* Top row: thumb + meta + badge + remove */}
                <Box sx={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
                  <Thumb src={item.previewUrl} alt={item.file.name} />
                  <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontSize: 14, fontWeight: 500 }} noWrap>{item.file.name}</Typography>
                    <Typography sx={{ fontSize: 12, color: 'text.disabled', mt: 0.3 }}>
                      Original: {fmtSize(item.originalSize)}
                      {item.resultSize !== undefined && (
                        <> → <Box component="span" sx={{ color: item.resultSize < item.originalSize ? 'success.main' : 'warning.main', fontWeight: 600 }}>
                          {fmtSize(item.resultSize)} ({savings(item.originalSize, item.resultSize)})
                        </Box></>
                      )}
                    </Typography>
                    {item.qualityUsed !== undefined && item.qualityUsed < 100 && (
                      <Typography sx={{ fontSize: 11, color: 'text.disabled', mt: 0.2 }}>
                        {sidebarFmt.label} quality: {item.qualityUsed}%
                      </Typography>
                    )}
                    {item.status === 'error' && (
                      <Typography sx={{ fontSize: 11, color: 'error.main', mt: 0.3 }}>{item.error}</Typography>
                    )}
                  </Box>
                  <Box sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 1 }}>
                    {item.status === 'pending' && <Badge variant="default">Pending</Badge>}
                    {item.status === 'compressing' && <Badge variant="compressing">Working…</Badge>}
                    {item.status === 'done' && <Badge variant="done" onClick={() => downloadOne(item)}>⬇ Download</Badge>}
                    {item.status === 'error' && <Badge variant="error">Error</Badge>}
                    <RemoveBtn onClick={() => removeItem(item.id)} title="Remove">✕</RemoveBtn>
                  </Box>
                </Box>

                {/* Binary search progress bar */}
                {item.status === 'compressing' && item.binarySearchProgress !== undefined && (
                  <Box sx={{ mt: 1 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 0.5 }}>
                      <Typography sx={{ fontSize: 11, color: 'text.disabled' }}>
                        {mode === 'target' ? 'Finding optimal quality…' : 'Encoding…'}
                      </Typography>
                      <Typography sx={{ fontSize: 11, color: 'text.disabled' }}>
                        {item.binarySearchProgress}%
                      </Typography>
                    </Box>
                    <LinearProgress
                      variant="determinate"
                      value={item.binarySearchProgress}
                      sx={{ borderRadius: 1, height: 4 }}
                    />
                  </Box>
                )}

                {/* Before / after preview (shown when done) */}
                {item.status === 'done' && item.resultUrl && (
                  <PreviewGrid sx={{ mt: 1 }}>
                    <Box>
                      <PreviewLabel>Before</PreviewLabel>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.previewUrl}
                        alt="original"
                        style={{ width: '100%', borderRadius: 6, display: 'block', border: '1px solid rgba(0,0,0,0.08)' }}
                      />
                    </Box>
                    <Box>
                      <PreviewLabel>After ({sidebarFmt.label})</PreviewLabel>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={item.resultUrl}
                        alt="compressed"
                        style={{ width: '100%', borderRadius: 6, display: 'block', border: '1px solid rgba(0,0,0,0.08)' }}
                      />
                    </Box>
                  </PreviewGrid>
                )}

              </FileRow>
            ))}
          </Box>
        </Layout>
      </Main>
    </>
  )
}
