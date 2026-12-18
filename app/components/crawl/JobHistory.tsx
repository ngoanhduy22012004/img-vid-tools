'use client'
import React, { useState } from 'react'
import {
  Box, Typography, IconButton, Tooltip, Dialog, DialogTitle, DialogContent, DialogContentText, DialogActions, Button, FormControlLabel, Switch, Chip,
} from '@mui/material'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import type { JobSummaryDto } from '@/types/crawl'
import { crawlApi, CrawlApiError } from './api'
import { Card, SectionTitle, StatusChip, QualityChip, fmtDate, ACTIVE_STATUSES } from './ui'

export default function JobHistory({ jobs, isAdmin, showAll, onShowAll, onOpen, onDeleted }: {
  jobs: JobSummaryDto[]; isAdmin: boolean; showAll: boolean; onShowAll: (v: boolean) => void; onOpen: (id: string) => void; onDeleted: () => void
}) {
  const [toDelete, setToDelete] = useState<JobSummaryDto | null>(null)
  const [error, setError] = useState<string | null>(null)

  const remove = async () => {
    if (!toDelete) return
    try {
      await crawlApi(`/api/crawl/jobs/${toDelete.id}`, { method: 'DELETE' })
      setToDelete(null)
      onDeleted()
    } catch (err) {
      setError(err instanceof CrawlApiError ? err.message : 'Delete failed')
    }
  }

  return (
    <Card>
      <Box sx={{ display: 'flex', alignItems: 'center' }}>
        <SectionTitle hint="Your crawl jobs (most recent first).">History</SectionTitle>
        {isAdmin && (
          <FormControlLabel sx={{ ml: 'auto' }} control={<Switch size="small" checked={showAll} onChange={e => onShowAll(e.target.checked)} />} label={<Typography sx={{ fontSize: 13 }}>All users</Typography>} />
        )}
      </Box>
      {jobs.length === 0 && <Typography sx={{ fontSize: 14, color: 'text.disabled' }}>No crawl jobs yet.</Typography>}
      {jobs.map(j => (
        <Box key={j.id} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, py: 1, borderTop: '1px solid', borderColor: 'divider' }}>
          <StatusChip status={j.status} />
          <Box sx={{ flex: 1, minWidth: 0, cursor: 'pointer' }} onClick={() => onOpen(j.id)}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
              <Typography sx={{ fontSize: 14, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{j.startUrl}</Typography>
              {j.options.scopeMode === 'domain' && <Chip size="small" label={`whole domain: ${j.options.domain}`} sx={{ height: 20, fontSize: 11, flexShrink: 0 }} />}
            </Box>
            <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>
              {fmtDate(j.createdAt)} · run {j.runNo} · {j.counters.succeeded} pages · {j.counters.records} records{isAdmin && showAll ? ` · owner ${j.ownerId}` : ''}
            </Typography>
          </Box>
          <QualityChip verdict={j.quality?.verdict} />
          <Tooltip title="Open"><IconButton size="small" onClick={() => onOpen(j.id)}><OpenInNewIcon fontSize="small" /></IconButton></Tooltip>
          <Tooltip title={ACTIVE_STATUSES.includes(j.status) ? 'Stop the job before deleting' : 'Delete job and all its data'}>
            <span>
              <IconButton size="small" disabled={ACTIVE_STATUSES.includes(j.status)} onClick={() => { setError(null); setToDelete(j) }}>
                <DeleteOutlineIcon fontSize="small" />
              </IconButton>
            </span>
          </Tooltip>
        </Box>
      ))}

      <Dialog open={!!toDelete} onClose={() => setToDelete(null)}>
        <DialogTitle>Delete this crawl job?</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ fontSize: 14 }}>
            {toDelete?.startUrl}
            <br />
            All crawled pages, records, logs and export files for this job are permanently deleted. This cannot be undone.
          </DialogContentText>
          {error && <Typography sx={{ color: 'error.main', fontSize: 13, mt: 1 }}>{error}</Typography>}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setToDelete(null)}>Cancel</Button>
          <Button color="error" variant="contained" onClick={remove}>Delete permanently</Button>
        </DialogActions>
      </Dialog>
    </Card>
  )
}
