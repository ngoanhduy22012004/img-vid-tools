'use client'
import { useState, useRef } from 'react'
import { styled, alpha } from '@mui/material'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import Slider from '@mui/material/Slider'
import Divider from '@mui/material/Divider'
import Navbar from '../components/Navbar'
import DropZone from '../components/DropZone'

// ── Styled components ──────────────────────────────────────────────

const Main = styled(Box)({
  maxWidth: 1280,
  margin: '0 auto',
  padding: '36px 24px 60px',
})

const Layout = styled(Box)(({ theme }) => ({
  display: 'grid',
  gridTemplateColumns: '260px 1fr',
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

const FormatGrid = styled(Box)({
  display: 'grid',
  gridTemplateColumns: '1fr 1fr',
  gap: 6,
})

const FormatButton = styled(Button, {
  shouldForwardProp: (p) => p !== 'active',
})<{ active?: boolean }>(({ theme, active }) => ({
  padding: '8px 0',
  borderRadius: theme.shape.borderRadius,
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

const ConvertButton = styled(Button)(({ theme }) => ({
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

const DownloadAllButton = styled(Button)(({ theme }) => ({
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

const FileList = styled(Box)({ display: 'flex', flexDirection: 'column', gap: 10 })

const FileRow = styled(Box, {
  shouldForwardProp: (p) => p !== 'status',
})<{ status: string }>(({ theme, status }) => ({
  display: 'flex',
  alignItems: 'center',
  gap: 14,
  padding: '14px 16px',
  background: theme.palette.background.paper,
  borderRadius: theme.shape.borderRadius,
  boxShadow: `0 2px 12px ${alpha(theme.palette.primary.main, 0.07)}`,
  borderLeft: `4px solid ${
    status === 'converting' ? theme.palette.warning.main
    : status === 'done' ? theme.palette.success.main
    : status === 'error' ? theme.palette.error.main
    : theme.palette.divider
  }`,
  transition: 'border-color 0.2s',
}))

const Thumb = styled('img')({
  width: 52,
  height: 52,
  objectFit: 'cover',
  borderRadius: 6,
  flexShrink: 0,
  background: '#F5F7F9',
})

const Badge = styled(Box, {
  shouldForwardProp: (p) => p !== 'variant',
})<{ variant?: 'converting' | 'done' | 'error' | 'default' }>(({ theme, variant }) => ({
  display: 'inline-block',
  padding: '5px 12px',
  borderRadius: 200,
  fontSize: 12,
  fontWeight: 600,
  userSelect: 'none',
  cursor: variant === 'done' ? 'pointer' : 'default',
  background:
    variant === 'converting' ? '#FFF8E1'
    : variant === 'done' ? '#F0FFF4'
    : variant === 'error' ? '#FFF0F0'
    : theme.palette.background.default,
  color:
    variant === 'converting' ? theme.palette.warning.main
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
  transition: 'background 0.15s, color 0.15s',
  '&:hover': { background: alpha(theme.palette.error.main, 0.08), color: theme.palette.error.main },
}))

// ── Types & helpers ────────────────────────────────────────────────

const FORMATS = ['webp', 'png', 'jpeg', 'avif', 'bmp']
type Status = 'pending' | 'converting' | 'done' | 'error'

interface ImageItem {
  id: string
  file: File
  preview: string
  status: Status
  error?: string
  resultBlob?: Blob
  resultName?: string
}

function uid() { return Math.random().toString(36).slice(2) }

async function convertImage(file: File, format: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = img.naturalWidth
      canvas.height = img.naturalHeight
      const ctx = canvas.getContext('2d')!
      ctx.drawImage(img, 0, 0)
      URL.revokeObjectURL(url)
      canvas.toBlob(
        (blob) => blob ? resolve(blob) : reject(new Error('Conversion failed')),
        format === 'jpeg' ? 'image/jpeg' : `image/${format}`,
        quality / 100,
      )
    }
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Could not load image')) }
    img.src = url
  })
}

// ── Page ───────────────────────────────────────────────────────────

export default function ConvertPage() {
  const [items, setItems] = useState<ImageItem[]>([])
  const [targetFormat, setTargetFormat] = useState('webp')
  const [quality, setQuality] = useState(90)
  const [converting, setConverting] = useState(false)
  const abortRef = useRef(false)

  const addFiles = (files: File[]) =>
    setItems(prev => [...prev, ...files.map(f => ({ id: uid(), file: f, preview: URL.createObjectURL(f), status: 'pending' as Status }))])

  const removeItem = (id: string) =>
    setItems(prev => { const item = prev.find(i => i.id === id); if (item) URL.revokeObjectURL(item.preview); return prev.filter(i => i.id !== id) })

  const clearAll = () => { items.forEach(i => URL.revokeObjectURL(i.preview)); setItems([]) }

  const convertAll = async () => {
    if (!items.length) return
    abortRef.current = false
    setConverting(true)
    for (const item of items) {
      if (abortRef.current) break
      if (item.status === 'done') continue
      setItems(prev => prev.map(i => i.id === item.id ? { ...i, status: 'converting' } : i))
      try {
        const blob = await convertImage(item.file, targetFormat, quality)
        const ext = targetFormat === 'jpeg' ? 'jpg' : targetFormat
        const resultName = `${item.file.name.replace(/\.[^.]+$/, '')}.${ext}`
        setItems(prev => prev.map(i => i.id === item.id ? { ...i, status: 'done', resultBlob: blob, resultName } : i))
      } catch (e) {
        setItems(prev => prev.map(i => i.id === item.id ? { ...i, status: 'error', error: (e as Error).message } : i))
      }
    }
    setConverting(false)
  }

  const downloadOne = (item: ImageItem) => {
    if (!item.resultBlob || !item.resultName) return
    const url = URL.createObjectURL(item.resultBlob)
    const a = document.createElement('a')
    a.href = url; a.download = item.resultName; a.click()
    URL.revokeObjectURL(url)
  }

  const downloadAll = async () => {
    const done = items.filter(i => i.status === 'done' && i.resultBlob)
    if (!done.length) return
    if (done.length === 1) { downloadOne(done[0]); return }
    try {
      const { default: JSZip } = await import('jszip')
      const zip = new JSZip()
      done.forEach(item => zip.file(item.resultName!, item.resultBlob!))
      const blob = await zip.generateAsync({ type: 'blob' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = 'converted_images.zip'; a.click()
      URL.revokeObjectURL(url)
    } catch {
      done.forEach(downloadOne)
    }
  }

  const lossyFormats = ['jpeg', 'webp', 'avif']
  const doneCount = items.filter(i => i.status === 'done').length
  const errCount = items.filter(i => i.status === 'error').length

  return (
    <>
      <Navbar />
      <Main>
        <Box sx={{ mb: 4 }}>
          <Typography variant="h2" sx={{ fontSize: 32, mb: 0.75 }}>Convert Images</Typography>
          <Typography sx={{ fontSize: 14, color: 'text.disabled' }}>
            Batch-convert multiple images to any format. All processing happens in your browser.
          </Typography>
        </Box>

        <Layout>
          {/* ── Sidebar ── */}
          <Sidebar>
            <Box>
              <SectionLabel>Output format</SectionLabel>
              <Divider sx={{ mb: 1.5 }} />
              <FormatGrid>
                {FORMATS.map(f => (
                  <FormatButton key={f} active={targetFormat === f} onClick={() => setTargetFormat(f)}>
                    {f === 'jpeg' ? 'JPG' : f.toUpperCase()}
                  </FormatButton>
                ))}
              </FormatGrid>
            </Box>

            {lossyFormats.includes(targetFormat) && (
              <Box>
                <SectionLabel>Quality: {quality}%</SectionLabel>
                <Divider sx={{ mb: 1.5 }} />
                <Slider min={10} max={100} step={1} value={quality}
                  onChange={(_, v) => setQuality(v as number)} sx={{ color: 'primary.main' }} />
                <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                  <Typography sx={{ fontSize: 11, color: 'text.disabled' }}>Low</Typography>
                  <Typography sx={{ fontSize: 11, color: 'text.disabled' }}>High</Typography>
                </Box>
              </Box>
            )}

            <Box>
              <SectionLabel>Summary</SectionLabel>
              <Divider sx={{ mb: 1.5 }} />
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                {[
                  { label: 'Total', value: items.length, color: 'text.secondary' },
                  { label: 'Pending', value: items.filter(i => i.status === 'pending').length, color: 'text.secondary' },
                  { label: 'Done', value: doneCount, color: 'success.main' },
                  { label: 'Error', value: errCount, color: 'error.main' },
                ].map(row => (
                  <Box key={row.label} sx={{ display: 'flex', justifyContent: 'space-between' }}>
                    <Typography sx={{ fontSize: 13, color: row.color }}>{row.label}</Typography>
                    <Typography sx={{ fontSize: 13, fontWeight: 600, color: row.color }}>{row.value}</Typography>
                  </Box>
                ))}
              </Box>
            </Box>

            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
              <ConvertButton onClick={convertAll} disabled={converting || !items.length}>
                {converting ? 'Converting…' : `⚡ Convert${items.length ? ` (${items.length})` : ' all'}`}
              </ConvertButton>
              {doneCount > 0 && (
                <DownloadAllButton variant="outlined" onClick={downloadAll}>
                  ⬇ Download {doneCount > 1 ? `all (${doneCount}) as ZIP` : 'result'}
                </DownloadAllButton>
              )}
              {items.length > 0 && (
                <ClearButton variant="outlined" onClick={clearAll} disabled={converting}>
                  ✕ Clear all
                </ClearButton>
              )}
            </Box>
          </Sidebar>

          {/* ── File list ── */}
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5 }}>
            <DropZone onFiles={addFiles} multiple label="Drop more images here or click to add" />
            {items.length > 0 && (
              <FileList>
                {items.map(item => (
                  <FileRow key={item.id} status={item.status}>
                    <Thumb src={item.preview} alt={item.file.name} />
                    <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.3 }}>
                      <Typography sx={{ fontSize: 14, fontWeight: 500 }} noWrap>{item.file.name}</Typography>
                      <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>{(item.file.size / 1024).toFixed(1)} KB</Typography>
                      {item.status === 'error' && <Typography sx={{ fontSize: 11, color: 'error.main' }}>{item.error}</Typography>}
                    </Box>
                    <Box sx={{ flexShrink: 0 }}>
                      {item.status === 'pending' && <Badge variant="default">Pending</Badge>}
                      {item.status === 'converting' && <Badge variant="converting">Converting…</Badge>}
                      {item.status === 'done' && <Badge variant="done" onClick={() => downloadOne(item)}>⬇ Download</Badge>}
                      {item.status === 'error' && <Badge variant="error">Error</Badge>}
                    </Box>
                    <RemoveBtn onClick={() => removeItem(item.id)} title="Remove">✕</RemoveBtn>
                  </FileRow>
                ))}
              </FileList>
            )}
          </Box>
        </Layout>
      </Main>
    </>
  )
}
