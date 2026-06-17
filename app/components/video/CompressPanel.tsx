'use client'
import { Box, Chip, Typography, Alert } from '@mui/material'
import { useVideoEditor } from './VideoEditorContext'
import { RESOLUTION_PRESETS } from '@/app/utils/videoEditorTypes'
import type { ResolutionPreset } from '@/app/utils/videoEditorTypes'

const PRESETS: ResolutionPreset[] = ['original', '1080p', '720p', '480p']

export default function CompressPanel() {
  const { resolution, setResolution, videoFile, fileSizeWarning } = useVideoEditor()

  return (
    <Box>
      {fileSizeWarning && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {fileSizeWarning}
        </Alert>
      )}

      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        {videoFile
          ? `File size: ${(videoFile.size / 1024 / 1024).toFixed(1)} MB`
          : 'No file loaded'}
      </Typography>

      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        {PRESETS.map((p) => {
          const preset = RESOLUTION_PRESETS[p]
          return (
            <Chip
              key={p}
              label={preset.label}
              size="small"
              color={resolution === p ? 'primary' : 'default'}
              onClick={() => setResolution(p)}
              aria-pressed={resolution === p}
            />
          )
        })}
      </Box>

      <Typography variant="caption" color="text.secondary" sx={{ mt: 2, display: 'block' }}>
        CRF: {RESOLUTION_PRESETS[resolution].crf} — lower = better quality, larger file
      </Typography>
    </Box>
  )
}
