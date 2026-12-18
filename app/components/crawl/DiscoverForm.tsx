'use client'
import TravelExploreIcon from '@mui/icons-material/TravelExplore'
import { Box, Button, TextField, Alert, CircularProgress, Typography } from '@mui/material'
import React, { useState } from 'react'
import type { JobSummaryDto } from '@/types/crawl'
import { crawlApi, CrawlApiError } from './api'
import { Card, SectionTitle } from './ui'

export default function DiscoverForm({ onCreated }: { onCreated: (job: JobSummaryDto) => void }) {
  const [url, setUrl] = useState('')
  const [pathPrefix, setPathPrefix] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await crawlApi<{ job: JobSummaryDto }>('/api/crawl/discover', {
        method: 'POST',
        body: JSON.stringify({ url: url.trim(), ...(pathPrefix.trim() ? { pathPrefix: pathPrefix.trim() } : {}) }),
      })
      onCreated(res.job)
    } catch (err) {
      setError(err instanceof CrawlApiError ? [err.message, ...(err.details ?? [])].join(' — ') : 'Discovery failed')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <SectionTitle hint="Step 1 — we check robots.txt, access restrictions, sitemaps and rendering before anything is crawled.">
        Discover a website
      </SectionTitle>
      <Box component="form" onSubmit={submit} sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'flex-start' }}>
        <TextField
          label="Start URL"
          placeholder="https://example.com/products or example.com"
          value={url}
          onChange={e => setUrl(e.target.value)}
          size="small"
          required
          sx={{ flex: '1 1 420px' }}
          slotProps={{ htmlInput: { maxLength: 2048 } }}
        />
        <TextField
          label="Limit to path (optional)"
          placeholder="/products"
          value={pathPrefix}
          onChange={e => setPathPrefix(e.target.value)}
          size="small"
          sx={{ flex: '0 1 220px' }}
          slotProps={{ htmlInput: { maxLength: 512 } }}
        />
        <Button
          type="submit"
          variant="contained"
          disabled={busy || !url.trim()}
          startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <TravelExploreIcon />}
          sx={{ height: 40 }}
        >
          {busy ? 'Analyzing site…' : 'Discover'}
        </Button>
      </Box>
      {busy && (
        <Typography sx={{ fontSize: 12, color: 'text.disabled', mt: 1 }}>
          This takes a few seconds: requests to the site are rate-limited.
        </Typography>
      )}
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
    </Card>
  )
}
