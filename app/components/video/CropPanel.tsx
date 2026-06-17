'use client'
import { Box, Chip, FormControlLabel, Slider, Switch, TextField, Typography, Alert } from '@mui/material'
import { useVideoEditor } from './VideoEditorContext'
import type { AspectRatio } from '@/app/utils/videoEditorTypes'

const ASPECT_OPTIONS: { label: string; value: AspectRatio }[] = [
  { label: 'Free', value: 'free' },
  { label: '16:9', value: '16:9' },
  { label: '9:16', value: '9:16' },
  { label: '4:3', value: '4:3' },
  { label: '1:1', value: '1:1' },
]

export default function CropPanel() {
  const {
    meta, cropEnabled, setCropEnabled,
    cropAspect, setCropAspect,
    cropZoom, setCropZoom,
    cropX, cropY, cropW, cropH, setCropXYWH,
    cropError,
  } = useVideoEditor()

  if (!meta) {
    return <Typography variant="body2" color="text.secondary">Upload a video first.</Typography>
  }

  return (
    <Box>
      <FormControlLabel
        control={
          <Switch
            checked={cropEnabled}
            onChange={(e) => setCropEnabled(e.target.checked)}
            slotProps={{ input: { 'aria-label': 'Enable crop' } as React.InputHTMLAttributes<HTMLInputElement> }}
          />
        }
        label="Enable crop"
        sx={{ mb: 2 }}
      />

      {cropEnabled && (
        <>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
            Drag the crop area in the preview. Switch to another panel to compare.
          </Typography>

          {/* Aspect ratio chips */}
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 2 }}>
            {ASPECT_OPTIONS.map((opt) => (
              <Chip
                key={opt.value}
                label={opt.label}
                size="small"
                color={cropAspect === opt.value ? 'primary' : 'default'}
                onClick={() => setCropAspect(opt.value)}
                aria-pressed={cropAspect === opt.value}
              />
            ))}
          </Box>

          {/* Zoom */}
          <Typography variant="body2" sx={{ mb: 0.5 }}>Zoom</Typography>
          <Slider
            value={cropZoom}
            min={1}
            max={3}
            step={0.05}
            onChange={(_, v) => setCropZoom(v as number)}
            aria-label="Crop zoom"
            sx={{ mb: 2 }}
          />

          {/* Manual XYWH */}
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1, mb: 1 }}>
            {(
              [
                { label: 'X', val: cropX, key: 'x' },
                { label: 'Y', val: cropY, key: 'y' },
                { label: 'W', val: cropW, key: 'w' },
                { label: 'H', val: cropH, key: 'h' },
              ] as const
            ).map(({ label, val, key }) => (
              <TextField
                key={key}
                label={label}
                type="number"
                size="small"
                value={val}
                onChange={(e) => {
                  const n = parseInt(e.target.value, 10)
                  if (isNaN(n)) return
                  const nx = key === 'x' ? n : cropX
                  const ny = key === 'y' ? n : cropY
                  const nw = key === 'w' ? n : cropW
                  const nh = key === 'h' ? n : cropH
                  setCropXYWH(nx, ny, nw, nh)
                }}
                slotProps={{ htmlInput: { 'aria-label': `Crop ${label} in pixels`, min: 0 } }}
              />
            ))}
          </Box>

          {cropError && (
            <Alert severity="error" sx={{ mt: 1 }}>
              {cropError}
            </Alert>
          )}
        </>
      )}
    </Box>
  )
}
