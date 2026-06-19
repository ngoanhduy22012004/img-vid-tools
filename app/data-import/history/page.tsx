'use client'
import React, { useEffect, useState, useCallback } from 'react'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import Chip from '@mui/material/Chip'
import Alert from '@mui/material/Alert'
import CircularProgress from '@mui/material/CircularProgress'
import Dialog from '@mui/material/Dialog'
import DialogTitle from '@mui/material/DialogTitle'
import DialogContent from '@mui/material/DialogContent'
import DialogActions from '@mui/material/DialogActions'
import Divider from '@mui/material/Divider'
import { styled } from '@mui/material'
import RefreshIcon from '@mui/icons-material/Refresh'
import VisibilityIcon from '@mui/icons-material/Visibility'
import ReplayIcon from '@mui/icons-material/Replay'
import type { ImportHistoryRecord, ImportSnapshotRecord, ChunkError } from '@/types/import'

const TOKEN_KEY = 'import_bearer_token'

const Table = styled('table')(({ theme }) => ({
  width: '100%',
  borderCollapse: 'collapse',
  fontSize: 13,
  '& th': {
    background: theme.palette.grey[50],
    padding: '10px 14px',
    textAlign: 'left',
    fontWeight: 600,
    borderBottom: `1px solid ${theme.palette.divider}`,
    whiteSpace: 'nowrap',
  },
  '& td': {
    padding: '10px 14px',
    borderBottom: `1px solid ${theme.palette.divider}`,
    verticalAlign: 'middle',
  },
  '& tr:last-child td': { borderBottom: 'none' },
}))

const TableWrapper = styled(Box)(({ theme }) => ({
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  overflow: 'hidden',
}))

function StatusChip({ status }: { status: string }) {
  const map: Record<string, 'success' | 'warning' | 'error'> = {
    success: 'success', partial: 'warning', failed: 'error',
  }
  return <Chip label={status} color={map[status] ?? 'default'} size="small" />
}

function formatDate(iso: string) {
  return new Date(iso).toLocaleString()
}

interface DetailData {
  history: ImportHistoryRecord
  snapshot: ImportSnapshotRecord | null
}

export default function HistoryPage() {
  const [records, setRecords] = useState<ImportHistoryRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [detail, setDetail] = useState<DetailData | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [rerunStatus, setRerunStatus] = useState<'idle' | 'running' | 'done' | 'error'>('idle')
  const [rerunError, setRerunError] = useState('')
  const [unauthorizedError, setUnauthorizedError] = useState(false)

  const fetchHistory = useCallback(async () => {
    setLoading(true); setError('')
    try {
      const res = await fetch('/api/history')
      const json = await res.json()
      setRecords(json.records ?? [])
    } catch {
      setError('Failed to load history.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { fetchHistory() }, [fetchHistory])

  const openDetail = async (id: string) => {
    const res = await fetch(`/api/history/${id}`)
    const json = await res.json()
    setDetail(json)
    setDetailOpen(true)
  }

  const rerun = async () => {
    if (!detail?.snapshot) return
    const token = localStorage.getItem(TOKEN_KEY) ?? ''
    if (!token) { setRerunError('No token — update it in Settings.'); return }

    setRerunStatus('running'); setRerunError(''); setUnauthorizedError(false)
    try {
      const res = await fetch('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          entityId:  detail.snapshot.entityId,
          operation: detail.snapshot.operation,
          rows:      detail.snapshot.payload,
          token,
        }),
      })
      const json = await res.json()
      if (res.status === 401 || json.error === 'unauthorized') {
        setUnauthorizedError(true); setRerunStatus('idle'); return
      }
      if (!json.success) { setRerunError(json.error ?? 'Re-run failed.'); setRerunStatus('error'); return }
      setRerunStatus('done')
      setDetailOpen(false)
      fetchHistory()
    } catch {
      setRerunError('Network error.'); setRerunStatus('error')
    }
  }

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', mb: 3, gap: 2 }}>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>Import History</Typography>
        <Button size="small" startIcon={<RefreshIcon />} onClick={fetchHistory}>Refresh</Button>
      </Box>

      {unauthorizedError && (
        <Alert severity="error" sx={{ mb: 2 }}>
          Token expired — please update your token in <strong>Settings</strong>
        </Alert>
      )}

      {loading && <CircularProgress size={24} />}
      {error && <Alert severity="error">{error}</Alert>}

      {!loading && !error && records.length === 0 && (
        <Typography sx={{ color: 'text.secondary' }}>No import runs yet.</Typography>
      )}

      {!loading && records.length > 0 && (
        <TableWrapper>
          <Table>
            <thead>
              <tr>
                <th>Entity</th>
                <th>Operation</th>
                <th>Total</th>
                <th>Success</th>
                <th>Failed</th>
                <th>Status</th>
                <th>Started</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {records.map(r => (
                <tr key={r._id}>
                  <td><strong>{r.entity}</strong></td>
                  <td><Chip label={r.operation} size="small" variant="outlined" sx={{ textTransform: 'capitalize' }} /></td>
                  <td>{r.totalRows}</td>
                  <td style={{ color: r.successRows > 0 ? 'green' : undefined }}>{r.successRows}</td>
                  <td style={{ color: r.failedRows > 0 ? 'red' : undefined }}>{r.failedRows}</td>
                  <td><StatusChip status={r.status} /></td>
                  <td style={{ whiteSpace: 'nowrap', color: '#666' }}>{formatDate(r.startedAt)}</td>
                  <td>
                    <Button size="small" startIcon={<VisibilityIcon />} onClick={() => openDetail(r._id)}>
                      View
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        </TableWrapper>
      )}

      {/* Detail dialog */}
      <Dialog open={detailOpen} onClose={() => setDetailOpen(false)} maxWidth="md" fullWidth>
        {detail && (
          <>
            <DialogTitle>
              Run Details — {detail.history.entity} / {detail.history.operation}
            </DialogTitle>
            <DialogContent dividers>
              <Box sx={{ display: 'flex', gap: 3, mb: 2, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                {[
                  { label: 'Total',   value: detail.history.totalRows   },
                  { label: 'Success', value: detail.history.successRows },
                  { label: 'Failed',  value: detail.history.failedRows  },
                ].map(s => (
                  <Box key={s.label} sx={{ textAlign: 'center' }}>
                    <Typography variant="h5" sx={{ fontWeight: 700 }}>{s.value}</Typography>
                    <Typography variant="caption" sx={{ color: 'text.secondary' }}>{s.label}</Typography>
                  </Box>
                ))}
                <Box>
                  <StatusChip status={detail.history.status} />
                </Box>
              </Box>

              <Typography variant="caption" sx={{ color: 'text.secondary' }}>
                {formatDate(detail.history.startedAt)} → {formatDate(detail.history.completedAt)}
              </Typography>

              {detail.history.errors?.length > 0 && (
                <Box sx={{ mt: 2 }}>
                  <Typography sx={{ fontWeight: 600, fontSize: 13, mb: 1 }}>Errors</Typography>
                  {detail.history.errors.map((e: ChunkError, i: number) => (
                    <Alert key={i} severity="error" sx={{ mb: 0.5, py: 0 }}>
                      Chunk {e.chunkIndex + 1}: {e.message}
                    </Alert>
                  ))}
                </Box>
              )}

              <Divider sx={{ my: 2 }} />

              {detail.snapshot ? (
                <Box>
                  <Typography sx={{ fontWeight: 600, fontSize: 13, mb: 1 }}>
                    Snapshot — {detail.snapshot.payload.length} rows
                  </Typography>
                  <Box
                    component="pre"
                    sx={{
                      fontSize: 11, background: '#f5f5f5', borderRadius: 1,
                      p: 1.5, maxHeight: 200, overflow: 'auto', m: 0,
                    }}
                  >
                    {JSON.stringify(detail.snapshot.payload.slice(0, 5), null, 2)}
                    {detail.snapshot.payload.length > 5 && `\n… and ${detail.snapshot.payload.length - 5} more rows`}
                  </Box>

                  {rerunError && <Alert severity="error" sx={{ mt: 1 }}>{rerunError}</Alert>}
                </Box>
              ) : (
                <Typography sx={{ color: 'text.secondary', fontSize: 13 }}>No snapshot available.</Typography>
              )}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setDetailOpen(false)}>Close</Button>
              {detail.snapshot && (
                <Button
                  variant="contained"
                  disableElevation
                  startIcon={rerunStatus === 'running' ? <CircularProgress size={14} color="inherit" /> : <ReplayIcon />}
                  disabled={rerunStatus === 'running'}
                  onClick={rerun}
                >
                  Re-run Import
                </Button>
              )}
            </DialogActions>
          </>
        )}
      </Dialog>
    </Box>
  )
}
