'use client'
import { Box, Button, MenuItem, Select, Slider, TextField, Typography, FormControl, InputLabel } from '@mui/material'
import { useVideoEditor } from './VideoEditorContext'
import type { PositionOption } from '@/app/utils/videoEditorTypes'

const POSITIONS: { label: string; value: PositionOption }[] = [
  { label: 'Top-left', value: 'top-left' },
  { label: 'Top-right', value: 'top-right' },
  { label: 'Bottom-left', value: 'bottom-left' },
  { label: 'Bottom-right', value: 'bottom-right' },
]

export default function OverlayPanel() {
  const {
    overlayText, setOverlayText,
    textPosition, setTextPosition,
    logo, setLogo,
  } = useVideoEditor()

  const handleLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (logo?.url) URL.revokeObjectURL(logo.url)
    setLogo({
      file,
      url: URL.createObjectURL(file),
      xPercent: 5,
      yPercent: 5,
      widthPercent: 15,
      opacity: 1,
    })
    e.target.value = ''
  }

  return (
    <Box>
      {/* Text overlay */}
      <Typography variant="subtitle2" sx={{ mb: 1 }}>Text overlay</Typography>
      <TextField
        label="Text"
        value={overlayText}
        onChange={(e) => setOverlayText(e.target.value)}
        multiline
        rows={2}
        size="small"
        fullWidth
        sx={{ mb: 2 }}
        slotProps={{ htmlInput: { 'aria-label': 'Overlay text' } }}
      />

      <FormControl size="small" fullWidth sx={{ mb: 3 }}>
        <InputLabel id="text-pos-label">Position</InputLabel>
        <Select
          labelId="text-pos-label"
          value={textPosition}
          label="Position"
          onChange={(e) => setTextPosition(e.target.value as PositionOption)}
        >
          {POSITIONS.map((p) => (
            <MenuItem key={p.value} value={p.value}>{p.label}</MenuItem>
          ))}
        </Select>
      </FormControl>

      {/* Logo overlay */}
      <Typography variant="subtitle2" sx={{ mb: 1 }}>Logo overlay</Typography>
      <Box component="label" sx={{ display: 'block', mb: 2 }}>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          style={{ display: 'none' }}
          onChange={handleLogoFile}
          aria-label="Upload logo image"
        />
        <Button variant="outlined" component="span" size="small">
          {logo ? 'Replace logo' : 'Upload logo (PNG/JPG/WEBP)'}
        </Button>
      </Box>

      {logo && (
        <Box>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
            Drag the logo in the preview to reposition it.
          </Typography>

          <Typography variant="body2" sx={{ mb: 0.5 }}>
            Size: {logo.widthPercent}% of video width
          </Typography>
          <Slider
            value={logo.widthPercent}
            min={5}
            max={40}
            step={1}
            onChange={(_, v) => setLogo({ ...logo, widthPercent: v as number })}
            aria-label="Logo size percent"
            sx={{ mb: 2 }}
          />

          <Typography variant="body2" sx={{ mb: 0.5 }}>
            Opacity: {Math.round(logo.opacity * 100)}%
          </Typography>
          <Slider
            value={logo.opacity}
            min={0.1}
            max={1}
            step={0.05}
            onChange={(_, v) => setLogo({ ...logo, opacity: v as number })}
            aria-label="Logo opacity"
            sx={{ mb: 2 }}
          />

          <Button size="small" color="error" onClick={() => setLogo(null)} aria-label="Remove logo">
            Remove logo
          </Button>
        </Box>
      )}
    </Box>
  )
}
