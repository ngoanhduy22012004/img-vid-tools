'use client'
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Divider,
  LinearProgress,
  TextField,
  Typography,
} from '@mui/material'
import { useVideoEditor, secToMmss } from './VideoEditorContext'
import { buildSeoTxt } from '@/app/utils/seo'

export default function ExportPanel() {
  const {
    meta, videoFile, processing, progressPct, stage, ffmpegError, done,
    outputName, setOutputName, outputNameError,
    seoTitle, setSeoTitle, seoDescription, setSeoDescription,
    trimIn, trimOut,
    cropEnabled, cropError,
    processVideo, cancelProcessing,
  } = useVideoEditor()

  const canExport = !!videoFile && !processing && !outputNameError && !cropError

  const seoPreview =
    seoTitle || seoDescription
      ? buildSeoTxt({
          title: seoTitle,
          description: seoDescription,
          durationSec: trimOut - trimIn,
          outputName: outputName || 'output',
          today: new Date().toISOString().split('T')[0],
        })
      : null

  return (
    <Box>
      {/* Filename */}
      <TextField
        label="Output filename (no extension)"
        value={outputName}
        onChange={(e) => setOutputName(e.target.value)}
        error={!!outputNameError}
        helperText={outputNameError ?? undefined}
        size="small"
        fullWidth
        sx={{ mb: 3 }}
        slotProps={{ htmlInput: { 'aria-label': 'Output filename' } }}
      />

      {/* SEO */}
      <Typography variant="subtitle2" sx={{ mb: 1 }}>SEO metadata</Typography>
      <TextField
        label="Video title"
        value={seoTitle}
        onChange={(e) => setSeoTitle(e.target.value)}
        size="small"
        fullWidth
        sx={{ mb: 1.5 }}
        slotProps={{ htmlInput: { 'aria-label': 'SEO video title' } }}
      />
      <TextField
        label="Video description"
        value={seoDescription}
        onChange={(e) => setSeoDescription(e.target.value)}
        size="small"
        fullWidth
        multiline
        rows={3}
        sx={{ mb: 2 }}
        slotProps={{ htmlInput: { 'aria-label': 'SEO video description' } }}
      />

      {/* SEO preview */}
      {seoPreview && (
        <Box sx={{ mb: 2 }}>
          <Typography variant="caption" color="text.secondary">Preview (exported as _seo.txt)</Typography>
          <Box
            component="pre"
            sx={{
              mt: 0.5,
              p: 1.5,
              bgcolor: 'rgba(255,255,255,0.04)',
              borderRadius: 1,
              fontSize: 10,
              overflowX: 'auto',
              whiteSpace: 'pre-wrap',
              wordBreak: 'break-word',
              maxHeight: 180,
              color: 'text.secondary',
            }}
          >
            {seoPreview}
          </Box>
        </Box>
      )}

      <Divider sx={{ my: 2 }} />

      {/* Export summary */}
      {meta && (
        <Box sx={{ mb: 2 }}>
          <Typography variant="caption" color="text.secondary">
            Trim: {secToMmss(trimIn)} – {secToMmss(trimOut)}
            {cropEnabled ? ' · Crop enabled' : ''}
          </Typography>
        </Box>
      )}

      {/* Progress */}
      {processing && (
        <Box sx={{ mb: 2 }}>
          <LinearProgress variant="determinate" value={progressPct} sx={{ mb: 1 }} aria-label="Export progress" />
          <Typography variant="caption" color="text.secondary">
            {progressPct}% — {stage}
          </Typography>
        </Box>
      )}

      {/* Error */}
      {ffmpegError && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {ffmpegError}
        </Alert>
      )}

      {/* Success */}
      {done && !processing && (
        <Alert severity="success" sx={{ mb: 2 }}>
          Export complete — check your downloads.
        </Alert>
      )}

      {/* Crop validation warning */}
      {cropError && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {cropError} — fix in the Crop panel before exporting.
        </Alert>
      )}

      {/* Action buttons */}
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Button
          variant="contained"
          onClick={processVideo}
          disabled={!canExport}
          startIcon={processing ? <CircularProgress size={16} color="inherit" /> : null}
          aria-label="Export video"
          sx={{ flex: 1 }}
        >
          {processing ? 'Processing…' : 'Export video'}
        </Button>

        {processing && (
          <Button
            variant="outlined"
            color="error"
            onClick={cancelProcessing}
            aria-label="Cancel export"
          >
            Cancel
          </Button>
        )}
      </Box>
    </Box>
  )
}
