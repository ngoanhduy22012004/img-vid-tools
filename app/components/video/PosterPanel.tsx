'use client'
import { Box, Button, Typography } from '@mui/material'
import { useVideoEditor } from './VideoEditorContext'

export default function PosterPanel() {
  const { meta, posterDataUrl, posterTimeStr, capturePoster } = useVideoEditor()

  if (!meta) {
    return <Typography variant="body2" color="text.secondary">Upload a video first.</Typography>
  }

  return (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Seek the video to the frame you want, then click Capture.
      </Typography>

      <Button
        variant="outlined"
        size="small"
        onClick={capturePoster}
        aria-label="Capture current frame as poster image"
        sx={{ mb: 2 }}
      >
        Capture poster frame
      </Button>

      {posterDataUrl && (
        <Box>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
            Captured at {posterTimeStr}
          </Typography>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={posterDataUrl}
            alt="Poster preview"
            style={{ width: '100%', borderRadius: 4, border: '1px solid rgba(255,255,255,0.1)' }}
          />
        </Box>
      )}
    </Box>
  )
}
