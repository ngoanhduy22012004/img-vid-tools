'use client'
import { Box, Button, Tooltip, Typography, Alert } from '@mui/material'
import { VideoEditorProvider, useVideoEditor } from '@/app/components/video/VideoEditorContext'
import VideoPreview from '@/app/components/video/VideoPreview'
import TrimPanel from '@/app/components/video/TrimPanel'
import CropPanel from '@/app/components/video/CropPanel'
import CaptionPanel from '@/app/components/video/CaptionPanel'
import OverlayPanel from '@/app/components/video/OverlayPanel'
import CompressPanel from '@/app/components/video/CompressPanel'
import PosterPanel from '@/app/components/video/PosterPanel'
import ExportPanel from '@/app/components/video/ExportPanel'
import { PANELS } from '@/app/utils/videoEditorTypes'
import type { Panel } from '@/app/utils/videoEditorTypes'

// ── Panel router ─────────────────────────────────────────────────────

function ActivePanel({ panel }: { panel: Panel }) {
  switch (panel) {
    case 'trim':     return <TrimPanel />
    case 'crop':     return <CropPanel />
    case 'captions': return <CaptionPanel />
    case 'overlay':  return <OverlayPanel />
    case 'compress': return <CompressPanel />
    case 'poster':   return <PosterPanel />
    case 'export':   return <ExportPanel />
  }
}

// ── Inner editor (consumes context) ──────────────────────────────────

function VideoEditor() {
  const {
    videoFile, videoUrl, loadVideo, unloadVideo, meta, fileSizeWarning,
    detectedRotation,
    activePanel, setActivePanel,
  } = useVideoEditor()

  const handleFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) loadVideo(file)
    e.target.value = ''
  }

  return (
    <Box
      sx={{
        display: 'flex',
        height: 'calc(100vh - 56px)',
        overflow: 'hidden',
        bgcolor: 'background.default',
      }}
    >
      {/* ── Left sidebar ── */}
      <Box
        component="aside"
        aria-label="Video editing controls"
        sx={{
          width: 300,
          flexShrink: 0,
          display: 'flex',
          flexDirection: 'column',
          borderRight: '1px solid',
          borderColor: 'divider',
          overflow: 'hidden',
        }}
      >
        {/* File bar */}
        <Box
          sx={{
            p: 2,
            borderBottom: '1px solid',
            borderColor: 'divider',
            display: 'flex',
            flexDirection: 'column',
            gap: 1,
          }}
        >
          <Box component="label">
            <input
              type="file"
              accept="video/*"
              style={{ display: 'none' }}
              onChange={handleFileInput}
              aria-label="Upload video file"
            />
            <Button variant="contained" component="span" size="small" fullWidth>
              {videoFile ? 'Replace video' : 'Upload video'}
            </Button>
          </Box>

          {videoFile && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Typography
                variant="caption"
                color="text.secondary"
                noWrap
                sx={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}
                title={videoFile.name}
              >
                {videoFile.name}
              </Typography>
              <Button
                size="small"
                color="error"
                onClick={unloadVideo}
                aria-label="Remove video"
                sx={{ flexShrink: 0, minWidth: 0, px: 1 }}
              >
                ✕
              </Button>
            </Box>
          )}

          {meta && (
            <Typography variant="caption" color="text.secondary">
              {meta.width}×{meta.height}
              {detectedRotation !== 0 && ` · rotated ${detectedRotation}°`}
            </Typography>
          )}

          {fileSizeWarning && (
            <Alert severity="warning" sx={{ py: 0.5, fontSize: 12 }}>
              {fileSizeWarning}
            </Alert>
          )}
        </Box>

        {/* Function nav */}
        <Box
          component="nav"
          aria-label="Editor panels"
          sx={{
            borderBottom: '1px solid',
            borderColor: 'divider',
          }}
        >
          {PANELS.map((p) => (
            <Tooltip key={p.id} title={p.label} placement="right" arrow>
              <Box
                component="button"
                onClick={() => setActivePanel(p.id)}
                aria-current={activePanel === p.id ? 'page' : undefined}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1.5,
                  width: '100%',
                  px: 2,
                  py: 1.2,
                  border: 'none',
                  bgcolor: activePanel === p.id ? 'action.selected' : 'transparent',
                  color: activePanel === p.id ? 'primary.main' : 'text.primary',
                  cursor: 'pointer',
                  textAlign: 'left',
                  fontSize: 13,
                  fontFamily: 'inherit',
                  transition: 'background 0.15s',
                  '&:hover': { bgcolor: 'action.hover' },
                }}
              >
                <span aria-hidden="true">{p.icon}</span>
                {p.label}
              </Box>
            </Tooltip>
          ))}
        </Box>

        {/* Panel body */}
        <Box
          sx={{
            flex: 1,
            overflowY: 'auto',
            p: 2,
          }}
          role="region"
          aria-label={`${activePanel} settings`}
        >
          <ActivePanel panel={activePanel} />
        </Box>
      </Box>

      {/* ── Right: video preview ── */}
      <Box
        sx={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {!videoUrl && (
          <Box
            sx={{
              p: 2,
              borderBottom: '1px solid',
              borderColor: 'divider',
              textAlign: 'center',
            }}
          >
            <Typography variant="body2" color="text.secondary">
              Upload a video using the panel on the left to get started.
            </Typography>
          </Box>
        )}
        <VideoPreview />
      </Box>
    </Box>
  )
}

// ── Page ──────────────────────────────────────────────────────────────

export default function EditVideoPage() {
  return (
    <VideoEditorProvider>
      <VideoEditor />
    </VideoEditorProvider>
  )
}
