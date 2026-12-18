'use client'
import React, { useRef, useState } from 'react'
import {
  Box, Button, LinearProgress, Typography, Alert, Chip, Tabs, Tab, Tooltip, CircularProgress, Dialog, DialogTitle,
  DialogContent, DialogContentText, DialogActions,
} from '@mui/material'
import PauseIcon from '@mui/icons-material/Pause'
import PlayArrowIcon from '@mui/icons-material/PlayArrow'
import StopIcon from '@mui/icons-material/Stop'
import ReplayIcon from '@mui/icons-material/Replay'
import VerifiedUserIcon from '@mui/icons-material/VerifiedUser'
import type { JobAction, JobDetailDto } from '@/types/crawl'
import { crawlApi, CrawlApiError, newIdempotencyKey } from './api'
import { Card, Stat, StatusChip, QualityChip, fmtDate, ACTIVE_STATUSES } from './ui'

const OUTCOME_COLOR: Record<string, 'success' | 'error' | 'warning' | 'default' | 'info'> = {
  ok: 'success', unchanged: 'info', restricted: 'error', failed: 'error', skipped: 'default', out_of_scope: 'warning',
}

export default function RunPanel({ job, onChanged }: { job: JobDetailDto; onChanged: () => void }) {
  const [busy, setBusy] = useState<JobAction | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState(0)
  const [confirmAck, setConfirmAck] = useState(false)
  const keys = useRef<Partial<Record<JobAction, { key: string; version: string }>>>({})
  const c = job.counters
  const m = job.metrics
  const done = c.succeeded + c.failed + c.restricted
  const pct = Math.min(100, Math.round((done / Math.max(1, job.options.maxPages)) * 100))
  const active = ACTIVE_STATUSES.includes(job.status)

  const act = async (action: JobAction) => {
    // Same key while the job hasn't changed → a double click is one action.
    const stamp = `${job.status}-${job.runNo}-${job.updatedAt}`
    if (keys.current[action]?.version !== stamp) keys.current[action] = { key: newIdempotencyKey(), version: stamp }
    setBusy(action)
    setError(null)
    try {
      await crawlApi(`/api/crawl/jobs/${job.id}/action`, { method: 'POST', idempotencyKey: keys.current[action]!.key, body: JSON.stringify({ action }) })
      onChanged()
    } catch (err) {
      setError(err instanceof CrawlApiError ? err.message : 'Action failed')
    } finally {
      setBusy(null)
    }
  }

  const btn = (action: JobAction, label: string, icon: React.ReactNode, color: 'primary' | 'error' | 'warning' = 'primary', variant: 'contained' | 'outlined' = 'outlined') => (
    <Button size="small" variant={variant} color={color} disabled={!!busy} onClick={() => (action === 'acknowledge' ? setConfirmAck(true) : act(action))}
      startIcon={busy === action ? <CircularProgress size={12} color="inherit" /> : icon}>
      {label}
    </Button>
  )

  return (
    <Card>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mb: 2 }}>
        <Typography sx={{ fontWeight: 700, fontSize: 16 }}>Crawl run {job.runNo}</Typography>
        <StatusChip status={job.status} />
        <QualityChip verdict={job.quality?.verdict} />
        <Box sx={{ ml: 'auto', display: 'flex', gap: 1 }}>
          {(job.status === 'running' || job.status === 'queued') && btn('pause', 'Pause', <PauseIcon />, 'warning')}
          {['paused', 'interrupted', 'failed'].includes(job.status) && btn('resume', 'Resume', <PlayArrowIcon />, 'primary', 'contained')}
          {job.status === 'needs_operator' && btn('acknowledge', 'Acknowledge & resume', <VerifiedUserIcon />, 'primary', 'contained')}
          {job.status === 'completed' && btn('recrawl', 'Re-crawl (incremental)', <ReplayIcon />)}
          {['queued', 'running', 'pausing', 'paused', 'interrupted', 'needs_operator'].includes(job.status) && btn('stop', 'Stop', <StopIcon />, 'error')}
        </Box>
      </Box>

      {job.status === 'needs_operator' && (
        <Alert severity="error" sx={{ mb: 2 }}>
          <b>Operator review required.</b> {job.operatorReason}
          <div>The crawler will not continue until someone confirms it is appropriate. It never bypasses CAPTCHAs, logins or other access controls.</div>
        </Alert>
      )}
      {job.stopReason && job.status !== 'needs_operator' && (
        <Alert severity={job.status === 'completed' ? 'success' : job.status === 'failed' ? 'error' : 'warning'} sx={{ mb: 2 }}>{job.stopReason}</Alert>
      )}
      {job.controlRequestPending && <Alert severity="info" sx={{ mb: 2 }}>Stop requested — finishing the current page…</Alert>}
      {error && <Alert severity="error" sx={{ mb: 2 }}>{error}</Alert>}

      <Box sx={{ mb: 2 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, color: 'text.disabled', mb: 0.5 }}>
          <span>{done} / {job.options.maxPages} pages</span>
          <span>{c.queued} URLs discovered</span>
        </Box>
        <LinearProgress variant={active && done === 0 ? 'indeterminate' : 'determinate'} value={pct} sx={{ height: 8, borderRadius: 4 }} />
      </Box>

      <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap', mb: 2 }}>
        <Stat label="Succeeded" value={c.succeeded} tone="success" />
        <Stat label="Failed" value={c.failed} tone={c.failed ? 'error' : undefined} />
        <Stat label="Restricted" value={c.restricted} tone={c.restricted ? 'error' : undefined} />
        <Stat label="Skipped" value={c.skipped} />
        <Stat label="Retries" value={c.retries} tone={c.retries ? 'warning' : undefined} />
        <Stat label="Rate limited (429/503)" value={c.rateLimited} tone={c.rateLimited ? 'warning' : undefined} />
        <Stat label="Records" value={c.records} />
        <Stat label="Response p50 / p95" value={`${(m.responseTimeP50 / 1000).toFixed(1)}s / ${(m.responseTimeP95 / 1000).toFixed(1)}s`} />
        <Stat label="Pages / min" value={m.pagesPerMin} />
      </Box>

      {Object.keys(m.statusDistribution).length > 0 && (
        <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mb: 2, alignItems: 'center' }}>
          <Typography sx={{ fontSize: 12, color: 'text.disabled', mr: 0.5 }}>Responses:</Typography>
          {Object.entries(m.statusDistribution).map(([k, v]) => (
            <Chip key={k} size="small" variant="outlined" label={`${k}: ${v}`} color={/^2/.test(k) ? 'success' : /^(4|5)|error/.test(k) ? 'error' : 'default'} />
          ))}
        </Box>
      )}

      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ borderBottom: '1px solid', borderColor: 'divider', minHeight: 36, '& .MuiTab-root': { minHeight: 36, fontSize: 13 } }}>
        <Tab label={`Pages (${job.recentPages.length})`} />
        <Tab label="Log" />
        <Tab label="Audit trail" />
        <Tab label={`Hosts (${job.hosts.length})`} />
      </Tabs>
      <Box sx={{ maxHeight: 320, overflow: 'auto', mt: 1, fontSize: 13 }}>
        {tab === 0 && job.recentPages.map((p, i) => (
          <Box key={i} sx={{ display: 'flex', gap: 1, alignItems: 'center', py: 0.5, borderBottom: '1px solid', borderColor: 'divider' }}>
            <Chip size="small" label={p.outcome} color={OUTCOME_COLOR[p.outcome] ?? 'default'} variant="outlined" sx={{ minWidth: 84 }} />
            <Typography sx={{ fontSize: 12, color: 'text.disabled', width: 40 }}>{p.httpStatus ?? '—'}</Typography>
            <Tooltip title={p.error || p.title || ''}>
              <Typography sx={{ fontSize: 13, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1 }}>{p.url}</Typography>
            </Tooltip>
            <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>d{p.depth}</Typography>
          </Box>
        ))}
        {tab === 0 && job.recentPages.length === 0 && <Typography sx={{ color: 'text.disabled', fontSize: 13, py: 2 }}>No pages yet.</Typography>}
        {tab === 1 && job.logs.map((l, i) => (
          <Box key={i} sx={{ display: 'flex', gap: 1, py: 0.4, fontFamily: 'monospace', fontSize: 12, color: l.level === 'error' ? 'error.main' : l.level === 'warn' ? 'warning.dark' : 'text.secondary' }}>
            <span style={{ whiteSpace: 'nowrap' }}>{new Date(l.at).toLocaleTimeString()}</span>
            <span style={{ minWidth: 120 }}>{l.event}</span>
            <span style={{ wordBreak: 'break-word' }}>{l.message}{l.url ? ` — ${l.url}` : ''}</span>
          </Box>
        ))}
        {tab === 2 && [...job.auditTrail].reverse().map((a, i) => (
          <Box key={i} sx={{ py: 0.5, borderBottom: '1px solid', borderColor: 'divider', fontSize: 12 }}>
            <b>{fmtDate(a.at)}</b> · {a.actor} · {a.from ?? '∅'} → {a.to} · {a.reason}
          </Box>
        ))}
        {tab === 3 && job.hosts.map(h => (
          <Box key={h.origin} sx={{ display: 'flex', gap: 1, alignItems: 'center', py: 0.5, borderBottom: '1px solid', borderColor: 'divider' }}>
            <Chip size="small" label={h.excluded ? 'excluded' : 'active'} color={h.excluded ? 'warning' : 'success'} variant="outlined" sx={{ minWidth: 84 }} />
            <Typography sx={{ fontSize: 13, flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.origin}</Typography>
            <Typography sx={{ fontSize: 12, color: 'text.disabled', whiteSpace: 'nowrap' }}>
              {h.pages} page{h.pages === 1 ? '' : 's'} · robots.txt {h.robotsStatus.replace('_', ' ')}{h.crawlDelaySec ? ` · delay ${h.crawlDelaySec}s` : ''}
            </Typography>
            {h.excluded && <Tooltip title={h.excluded}><Typography sx={{ fontSize: 12, color: 'warning.dark', maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.excluded}</Typography></Tooltip>}
          </Box>
        ))}
        {tab === 3 && job.hosts.length === 0 && <Typography sx={{ color: 'text.disabled', fontSize: 13, py: 2 }}>Hosts appear here once the crawl starts.</Typography>}
      </Box>

      <Dialog open={confirmAck} onClose={() => setConfirmAck(false)}>
        <DialogTitle>Resume after an access restriction?</DialogTitle>
        <DialogContentText sx={{ px: 3 }}>{job.operatorReason}</DialogContentText>
        <DialogContent>
          <DialogContentText sx={{ fontSize: 14 }}>
            Only continue if you have confirmed the site permits this crawl. Restricted pages (CAPTCHA, login, paywall) will still be skipped, and the job
            pauses again if restrictions keep appearing. Your confirmation is recorded in the audit trail.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmAck(false)}>Cancel</Button>
          <Button variant="contained" onClick={() => { setConfirmAck(false); act('acknowledge') }}>I confirm — resume</Button>
        </DialogActions>
      </Dialog>
    </Card>
  )
}
