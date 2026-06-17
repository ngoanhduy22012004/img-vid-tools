'use client'
import { useState, useEffect } from 'react'
import { Box, Slider, TextField, Typography } from '@mui/material'
import { useVideoEditor, secToMmss, mmssToSec } from './VideoEditorContext'

export default function TrimPanel() {
  const { meta, trimIn, trimOut, setTrim, videoRef } = useVideoEditor()
  const dur = meta?.durationSec ?? 0

  const [inStr, setInStr] = useState(secToMmss(trimIn))
  const [outStr, setOutStr] = useState(secToMmss(trimOut))

  // Sync text fields when slider changes
  useEffect(() => { setInStr(secToMmss(trimIn)) }, [trimIn])
  useEffect(() => { setOutStr(secToMmss(trimOut)) }, [trimOut])

  const handleSlider = (_: Event, val: number | number[]) => {
    const [a, b] = val as number[]
    setTrim(a, b)
    if (videoRef.current) videoRef.current.currentTime = a
  }

  const commitIn = () => {
    const s = mmssToSec(inStr)
    if (!isNaN(s) && s >= 0 && s < trimOut) {
      setTrim(s, trimOut)
      if (videoRef.current) videoRef.current.currentTime = s
    } else {
      setInStr(secToMmss(trimIn))
    }
  }

  const commitOut = () => {
    const s = mmssToSec(outStr)
    if (!isNaN(s) && s > trimIn && s <= dur) {
      setTrim(trimIn, s)
    } else {
      setOutStr(secToMmss(trimOut))
    }
  }

  if (!meta) {
    return <Typography variant="body2" color="text.secondary">Upload a video first.</Typography>
  }

  const durationLabel = secToMmss(trimOut - trimIn)

  return (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Duration: <strong>{durationLabel}</strong>
      </Typography>

      <Slider
        value={[trimIn, trimOut]}
        min={0}
        max={dur}
        step={0.1}
        onChange={handleSlider}
        disableSwap
        aria-label="Trim range"
        sx={{ mb: 3 }}
      />

      <Box sx={{ display: 'flex', gap: 2 }}>
        <TextField
          label="Start"
          value={inStr}
          onChange={(e) => setInStr(e.target.value)}
          onBlur={commitIn}
          size="small"
          slotProps={{ htmlInput: { 'aria-label': 'Trim start time (MM:SS)' } }}
          sx={{ flex: 1 }}
        />
        <TextField
          label="End"
          value={outStr}
          onChange={(e) => setOutStr(e.target.value)}
          onBlur={commitOut}
          size="small"
          slotProps={{ htmlInput: { 'aria-label': 'Trim end time (MM:SS)' } }}
          sx={{ flex: 1 }}
        />
      </Box>
    </Box>
  )
}
