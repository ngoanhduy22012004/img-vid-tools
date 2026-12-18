'use client'
import React, { useEffect, useMemo, useState } from 'react'
import { useReactTable, getCoreRowModel, flexRender, type ColumnDef, type SortingState } from '@tanstack/react-table'
import {
  styled, alpha, Box, Tabs, Tab, Typography, TextField, Checkbox, Tooltip, Link, IconButton, CircularProgress, Alert,
  InputAdornment, Chip,
} from '@mui/material'
import SearchIcon from '@mui/icons-material/Search'
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft'
import ChevronRightIcon from '@mui/icons-material/ChevronRight'
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward'
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward'
import type { PreviewColumn, PreviewResponse, SheetInfo, SheetKey } from '@/types/crawl'
import { crawlApi, CrawlApiError } from './api'
import { Card, SectionTitle, safeHref } from './ui'

const TableWrapper = styled(Box)(({ theme }) => ({
  overflow: 'auto',
  maxHeight: 520,
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  '& table': { borderCollapse: 'collapse', width: '100%', fontSize: 13 },
  '& th': {
    background: theme.palette.grey[50],
    padding: '8px 12px',
    textAlign: 'left',
    fontWeight: 600,
    borderBottom: `1px solid ${theme.palette.divider}`,
    whiteSpace: 'nowrap',
    position: 'sticky',
    top: 0,
    zIndex: 1,
    cursor: 'pointer',
    userSelect: 'none',
  },
  '& td': {
    padding: '6px 12px',
    borderBottom: `1px solid ${theme.palette.divider}`,
    verticalAlign: 'top',
    maxWidth: 420,
  },
  '& tr.flag td': { background: alpha(theme.palette.warning.main, 0.08) },
  '& tr.bad td': { background: alpha(theme.palette.error.main, 0.06) },
}))

const MAX_CELL = 160

function Cell({ value, kind }: { value: unknown; kind?: PreviewColumn['kind'] }) {
  if (value === null || value === undefined || value === '') return <span style={{ color: '#bbb' }}>—</span>
  if (kind === 'bool' || typeof value === 'boolean') return <span>{value ? 'yes' : 'no'}</span>
  if (kind === 'date') return <span style={{ whiteSpace: 'nowrap' }}>{new Date(String(value)).toLocaleString()}</span>
  if (kind === 'number' || typeof value === 'number') return <span style={{ whiteSpace: 'nowrap' }}>{String(value)}</span>
  const text = String(value)
  const href = kind === 'url' ? safeHref(text) : null
  const short = text.length > MAX_CELL ? text.slice(0, MAX_CELL) + '…' : text
  const content = href ? (
    <Link href={href} target="_blank" rel="noopener noreferrer nofollow" underline="hover" sx={{ wordBreak: 'break-all' }}>{short}</Link>
  ) : (
    <span style={{ wordBreak: 'break-word' }}>{short}</span>
  )
  // Rendered as text only (React escapes it) — crawled content is never injected as HTML.
  return text.length > MAX_CELL ? <Tooltip title={<span style={{ whiteSpace: 'pre-wrap' }}>{text.slice(0, 4000)}</span>}>{content}</Tooltip> : content
}

function rowClass(sheet: SheetKey, row: Record<string, unknown>): string {
  if (sheet === 'pages') {
    if (row.outcome === 'failed' || row.outcome === 'restricted') return 'bad'
    if (row.structureChanged === 'yes' || row.structureChanged === true || row.anomaly === true) return 'flag'
  }
  if (sheet === 'rejected' || sheet === 'errors') return 'bad'
  if (sheet === 'urls' && row.status === 'Not crawled') return 'flag'
  return ''
}

export interface ResultPreviewProps {
  jobId: string
  sheets: SheetInfo[]
  selected: Set<SheetKey>
  onToggle: (key: SheetKey) => void
  refreshKey: number
}

export default function ResultPreview({ jobId, sheets, selected, onToggle, refreshKey }: ResultPreviewProps) {
  const [active, setActive] = useState<SheetKey>(sheets.find(s => s.key === 'text')?.key ?? sheets[0]?.key ?? 'summary')
  const [page, setPage] = useState(0)
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [sorting, setSorting] = useState<SortingState>([])
  const [tableIndex, setTableIndex] = useState(0)
  const [data, setData] = useState<PreviewResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!sheets.some(s => s.key === active) && sheets[0]) setActive(sheets[0].key)
  }, [sheets, active])

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQ(q), 350)
    return () => clearTimeout(t)
  }, [q])

  // Reset paging when the view changes.
  useEffect(() => setPage(0), [active, debouncedQ, sorting, tableIndex])

  useEffect(() => {
    let cancelled = false
    const params = new URLSearchParams({ sheet: active, page: String(page) })
    if (debouncedQ) params.set('q', debouncedQ)
    if (sorting[0]) {
      params.set('sort', sorting[0].id)
      params.set('dir', sorting[0].desc ? 'desc' : 'asc')
    }
    if (active === 'tables') params.set('table', String(tableIndex))
    setLoading(true)
    crawlApi<PreviewResponse>(`/api/crawl/jobs/${jobId}/preview?${params}`)
      .then(res => {
        if (!cancelled) {
          setData(res)
          setError(null)
        }
      })
      .catch(err => !cancelled && setError(err instanceof CrawlApiError ? err.message : 'Preview failed'))
      .finally(() => !cancelled && setLoading(false))
    return () => {
      cancelled = true
    }
  }, [jobId, active, page, debouncedQ, sorting, tableIndex, refreshKey])

  const columns = useMemo<ColumnDef<Record<string, unknown>>[]>(
    () => (data?.columns ?? []).map(c => ({
      id: c.key,
      accessorKey: c.key,
      header: c.label,
      cell: info => <Cell value={info.getValue()} kind={c.kind} />,
    })),
    [data?.columns]
  )

  const table = useReactTable({
    data: data?.rows ?? [],
    columns,
    getCoreRowModel: getCoreRowModel(),
    manualPagination: true,
    manualSorting: true,
    state: { sorting },
    onSortingChange: setSorting,
  })

  const total = data?.total ?? 0
  const pageSize = data?.pageSize ?? 50
  const pages = Math.max(1, Math.ceil(total / pageSize))

  return (
    <Card>
      <SectionTitle hint="Exactly what the Excel file will contain. Untick a sheet to leave it out of the export. Personal data is masked.">
        Preview
      </SectionTitle>

      <Tabs
        value={active}
        onChange={(_, v) => {
          setActive(v)
          setSorting([])
          setQ('')
          setTableIndex(0)
        }}
        variant="scrollable"
        scrollButtons="auto"
        sx={{ borderBottom: '1px solid', borderColor: 'divider', mb: 2, '& .MuiTab-root': { minHeight: 44, py: 0, pl: 0.5 } }}
      >
        {sheets.map(s => (
          <Tab
            key={s.key}
            value={s.key}
            label={
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
                <Checkbox
                  size="small"
                  checked={selected.has(s.key)}
                  onClick={e => e.stopPropagation()}
                  onChange={() => onToggle(s.key)}
                  slotProps={{ input: { 'aria-label': `Include ${s.name} in export` } as React.InputHTMLAttributes<HTMLInputElement> }}
                  sx={{ p: 0.5 }}
                />
                <span>{s.name}</span>
                <Chip size="small" label={s.key === 'tables' ? `${s.tableCount ?? 0} ${s.tableCount === 1 ? 'table' : 'tables'}` : s.rowCount} sx={{ height: 18, fontSize: 11, ml: 0.5 }} />
              </Box>
            }
          />
        ))}
      </Tabs>

      <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', mb: 1.5, flexWrap: 'wrap' }}>
        <TextField
          size="small"
          placeholder="Filter rows…"
          value={q}
          onChange={e => setQ(e.target.value)}
          slotProps={{ htmlInput: { maxLength: 200 }, input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
          sx={{ width: 280 }}
        />
        {active === 'tables' && (data?.tableCount ?? 0) > 0 && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <IconButton size="small" disabled={tableIndex === 0} onClick={() => setTableIndex(i => i - 1)}><ChevronLeftIcon /></IconButton>
            <Typography sx={{ fontSize: 13 }}>Table {tableIndex + 1} of {data?.tableCount}</Typography>
            <IconButton size="small" disabled={tableIndex + 1 >= (data?.tableCount ?? 0)} onClick={() => setTableIndex(i => i + 1)}><ChevronRightIcon /></IconButton>
          </Box>
        )}
        {loading && <CircularProgress size={16} />}
        <Typography sx={{ ml: 'auto', fontSize: 12, color: 'text.disabled' }}>
          {total.toLocaleString()} row{total === 1 ? '' : 's'}{debouncedQ ? ' matching' : ''}
        </Typography>
      </Box>

      {active === 'tables' && data?.tableSource && (
        <Typography sx={{ fontSize: 12, color: 'text.disabled', mb: 1 }}>
          Source: {data.tableSource}{data.tableCaption ? ` · “${data.tableCaption}”` : ''}
        </Typography>
      )}
      {error && <Alert severity="error" sx={{ mb: 1.5 }}>{error}</Alert>}

      <TableWrapper>
        <table>
          <thead>
            {table.getHeaderGroups().map(hg => (
              <tr key={hg.id}>
                {hg.headers.map(h => (
                  <th key={h.id} onClick={h.column.getToggleSortingHandler()}>
                    <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
                      {flexRender(h.column.columnDef.header, h.getContext())}
                      {h.column.getIsSorted() === 'asc' && <ArrowUpwardIcon sx={{ fontSize: 14 }} />}
                      {h.column.getIsSorted() === 'desc' && <ArrowDownwardIcon sx={{ fontSize: 14 }} />}
                    </Box>
                  </th>
                ))}
              </tr>
            ))}
          </thead>
          <tbody>
            {table.getRowModel().rows.map(r => (
              <tr key={r.id} className={rowClass(active, r.original)}>
                {r.getVisibleCells().map(cell => <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}
              </tr>
            ))}
            {!loading && table.getRowModel().rows.length === 0 && (
              <tr><td colSpan={Math.max(1, columns.length)} style={{ textAlign: 'center', color: '#999', padding: 24 }}>No rows</td></tr>
            )}
          </tbody>
        </table>
      </TableWrapper>

      <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 1, mt: 1 }}>
        <Typography sx={{ fontSize: 12, color: 'text.disabled' }}>Page {page + 1} of {pages}</Typography>
        <IconButton size="small" disabled={page === 0} onClick={() => setPage(p => p - 1)} aria-label="Previous page"><ChevronLeftIcon /></IconButton>
        <IconButton size="small" disabled={page + 1 >= pages} onClick={() => setPage(p => p + 1)} aria-label="Next page"><ChevronRightIcon /></IconButton>
      </Box>
    </Card>
  )
}
