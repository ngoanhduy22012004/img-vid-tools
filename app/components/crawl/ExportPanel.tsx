'use client'
import FileDownloadIcon from '@mui/icons-material/FileDownload'
import TableViewIcon from '@mui/icons-material/TableView'
import {
  Box, Button, Alert, CircularProgress, Typography, FormControlLabel, Checkbox, Dialog, DialogTitle, DialogContent,
  DialogContentText, DialogActions, Chip,
} from '@mui/material'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { EXPORT } from '@/lib/crawler/config'
import type { ExportDto, SheetInfo, SheetKey } from '@/types/crawl'
import { crawlApi, CrawlApiError, downloadExport, newIdempotencyKey } from './api'
import { Card, SectionTitle, fmtDate } from './ui'

export default function ExportPanel({ jobId, sheets, selected, isAdmin, disabled }: {
  jobId: string; sheets: SheetInfo[]; selected: Set<SheetKey>; isAdmin: boolean; disabled?: boolean
}) {
  const [exports, setExports] = useState<ExportDto[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sensitive, setSensitive] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const keyRef = useRef<{ key: string; sig: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await crawlApi<{ exports: ExportDto[] }>(`/api/crawl/jobs/${jobId}/exports`)
      setExports(res.exports)
    } catch {
      // non-fatal
    }
  }, [jobId])

  useEffect(() => {
    load()
  }, [load])

  const pending = exports.some(e => ['queued', 'running', 'validating'].includes(e.status))
  useEffect(() => {
    if (!pending) return
    const t = setInterval(load, 1500)
    return () => clearInterval(t)
  }, [pending, load])

  const chosen = sheets.filter(s => selected.has(s.key))
  const rows = chosen.reduce((n, s) => n + s.rowCount, 0)
  const tooBig = rows > EXPORT.maxRows

  const create = async () => {
    const sig = `${Array.from(selected).sort().join(',')}|${sensitive}`
    if (keyRef.current?.sig !== sig) keyRef.current = { key: newIdempotencyKey(), sig }
    setBusy(true)
    setError(null)
    try {
      await crawlApi(`/api/crawl/jobs/${jobId}/exports`, {
        method: 'POST',
        idempotencyKey: keyRef.current.key,
        body: JSON.stringify({ sheets: Array.from(selected), includeSensitive: sensitive }),
      })
      keyRef.current = null
      await load()
    } catch (err) {
      setError(err instanceof CrawlApiError ? err.message : 'Export failed')
    } finally {
      setBusy(false)
    }
  }

  const download = async (e: ExportDto) => {
    try {
      await downloadExport(e.id, e.fileName)
    } catch (err) {
      setError(err instanceof CrawlApiError ? err.message : 'Download failed')
    }
  }

  const latest = exports[0]

  return (
    <Card>
      <SectionTitle hint={`Files are generated on the server, integrity-checked, and kept for ${7} days. Only you${isAdmin ? ' and other admins' : ' and admins'} can download them.`}>
        Export to Excel
      </SectionTitle>

      <Typography sx={{ fontSize: 14, mb: 1.5 }}>
        {chosen.length} sheet{chosen.length === 1 ? '' : 's'} selected · {rows.toLocaleString()} rows
        {chosen.some(s => s.key === 'tables') && ((n: number) => ` · ${n} table worksheet${n === 1 ? '' : 's'}`)(sheets.find(s => s.key === 'tables')?.tableCount ?? 0)}
      </Typography>
      {tooBig && <Alert severity="warning" sx={{ mb: 1.5 }}>That is more than {EXPORT.maxRows.toLocaleString()} rows. Untick some sheets in the preview.</Alert>}

      {isAdmin && (
        <FormControlLabel
          control={<Checkbox checked={sensitive} onChange={e => (e.target.checked ? setConfirm(true) : setSensitive(false))} />}
          label={<Typography sx={{ fontSize: 14 }}>Include unmasked personal data (admin only, audited)</Typography>}
          sx={{ mb: 1 }}
        />
      )}

      <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', flexWrap: 'wrap' }}>
        <Button
          variant="contained"
          startIcon={busy ? <CircularProgress size={14} color="inherit" /> : <TableViewIcon />}
          disabled={busy || disabled || chosen.length === 0 || tooBig || pending}
          onClick={create}
        >
          {pending ? 'Generating…' : 'Generate Excel file'}
        </Button>
        {latest?.status === 'ready' && (
          <Button variant="outlined" startIcon={<FileDownloadIcon />} onClick={() => download(latest)}>
            Download {latest.fileName}
          </Button>
        )}
      </Box>
      {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      {latest?.status === 'failed' && <Alert severity="error" sx={{ mt: 2 }}>{latest.error}</Alert>}

      {exports.length > 0 && (
        <Box sx={{ mt: 2 }}>
          <Typography sx={{ fontSize: 12, color: 'text.disabled', mb: 0.5 }}>Recent exports</Typography>
          {exports.slice(0, 5).map(e => (
            <Box key={e.id} sx={{ display: 'flex', gap: 1, alignItems: 'center', py: 0.5, fontSize: 13, borderTop: '1px solid', borderColor: 'divider' }}>
              <Chip size="small" label={e.status} color={e.status === 'ready' ? 'success' : e.status === 'failed' ? 'error' : e.status === 'expired' ? 'default' : 'info'} variant="outlined" />
              {e.includeSensitive && <Chip size="small" label="UNMASKED" color="error" />}
              <span>{fmtDate(e.createdAt)}</span>
              <span style={{ color: '#999' }}>{e.sheets.length} sheets{e.sizeBytes ? ` · ${(e.sizeBytes / 1024).toFixed(0)} KB` : ''}</span>
              {e.sha256 && <span style={{ color: '#bbb', fontFamily: 'monospace', fontSize: 11 }} title={`SHA-256 ${e.sha256}`}>sha256 {e.sha256.slice(0, 10)}…</span>}
              {e.status === 'ready' && <Button size="small" sx={{ ml: 'auto' }} onClick={() => download(e)}>Download</Button>}
            </Box>
          ))}
        </Box>
      )}

      <Dialog open={confirm} onClose={() => setConfirm(false)}>
        <DialogTitle>Export unmasked personal data?</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ fontSize: 14 }}>
            The file will contain email addresses, phone numbers and other personal data exactly as published on the site. Only do this if there is a
            legal basis and a real need. The request is recorded in the job&apos;s audit trail and only admins can download the file.
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirm(false)}>Cancel</Button>
          <Button color="error" variant="contained" onClick={() => { setSensitive(true); setConfirm(false) }}>I am authorized</Button>
        </DialogActions>
      </Dialog>
    </Card>
  )
}
