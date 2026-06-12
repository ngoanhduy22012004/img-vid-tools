'use client'
import { useRef, useState, DragEvent } from 'react'
import { styled, alpha } from '@mui/material'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'

const Zone = styled(Box, {
  shouldForwardProp: (p) => p !== 'dragging',
})<{ dragging?: boolean }>(({ theme, dragging }) => ({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 8,
  padding: '40px 24px',
  border: `2px dashed ${dragging ? theme.palette.primary.main : theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  background: dragging ? theme.palette.primary.light : theme.palette.background.paper,
  cursor: 'pointer',
  transition: 'border-color 0.2s, background 0.2s',
  minHeight: 160,
  textAlign: 'center',
  '&:hover': {
    borderColor: theme.palette.primary.main,
    background: alpha(theme.palette.primary.main, 0.04),
  },
}))

interface Props {
  onFiles: (files: File[]) => void
  accept?: string
  multiple?: boolean
  label?: string
  inputRef?: React.RefObject<HTMLInputElement | null>
}

export default function DropZone({ onFiles, accept = 'image/*', multiple = false, label, inputRef: externalRef }: Props) {
  const [dragging, setDragging] = useState(false)
  const internalRef = useRef<HTMLInputElement>(null)
  const ref = externalRef ?? internalRef

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragging(false)
    const files = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'))
    if (files.length) onFiles(files)
  }

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    if (files.length) onFiles(files)
    e.target.value = ''
  }

  return (
    <Zone
      dragging={dragging}
      onClick={() => ref.current?.click()}
      onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
      onDragLeave={() => setDragging(false)}
      onDrop={handleDrop}
    >
      <input ref={ref} type="file" accept={accept} multiple={multiple} onChange={handleChange} hidden />
      <Box sx={{ fontSize: 36 }}>📂</Box>
      <Typography sx={{ fontSize: 15, fontWeight: 500, color: 'text.secondary' }}>
        {label ?? (multiple ? 'Drop images here or click to select' : 'Drop an image here or click to select')}
      </Typography>
      <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>
        Supports JPG, PNG, WebP, GIF, BMP, TIFF, AVIF
      </Typography>
    </Zone>
  )
}
