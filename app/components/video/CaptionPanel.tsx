'use client'
import { Box, Button, Chip, Typography } from '@mui/material'
import { useVideoEditor } from './VideoEditorContext'
import type { SubtitleMode } from '@/app/utils/videoEditorTypes'

const MODES: { label: string; value: SubtitleMode; desc: string }[] = [
  { label: 'Sidecar', value: 'sidecar', desc: 'Download .vtt file alongside video' },
  { label: 'Embedded', value: 'embedded', desc: 'Mux into MP4 (mov_text)' },
  { label: 'Burned-in', value: 'burned', desc: 'Bake text into pixels (drawtext)' },
]

export default function CaptionPanel() {
  const { captionFile, loadCaption, clearCaption, subtitleMode, setSubtitleMode } = useVideoEditor()

  const handleFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) loadCaption(file)
    e.target.value = ''
  }

  return (
    <Box>
      {/* Upload */}
      <Box component="label" sx={{ display: 'block', mb: 2 }}>
        <input
          type="file"
          accept=".vtt,.srt"
          style={{ display: 'none' }}
          onChange={handleFile}
          aria-label="Upload VTT or SRT caption file"
        />
        <Button variant="outlined" component="span" size="small">
          {captionFile ? 'Replace file' : 'Upload .vtt / .srt'}
        </Button>
      </Box>

      {captionFile && (
        <>
          <Typography variant="body2" sx={{ mb: 1 }}>
            {captionFile.name}
            <Button size="small" color="error" onClick={clearCaption} sx={{ ml: 1 }} aria-label="Remove caption file">
              Remove
            </Button>
          </Typography>

          {/* Mode selector */}
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            Subtitle mode:
          </Typography>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {MODES.map((m) => (
              <Box key={m.value} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Chip
                  label={m.label}
                  size="small"
                  color={subtitleMode === m.value ? 'primary' : 'default'}
                  onClick={() => setSubtitleMode(m.value)}
                  aria-pressed={subtitleMode === m.value}
                />
                <Typography variant="caption" color="text.secondary">
                  {m.desc}
                </Typography>
              </Box>
            ))}
          </Box>
        </>
      )}
    </Box>
  )
}
