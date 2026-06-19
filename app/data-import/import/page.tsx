'use client'
import React, { useState, useCallback, useRef, useEffect } from 'react'
import {
  useReactTable,
  getCoreRowModel,
  flexRender,
  createColumnHelper,
  type ColumnDef,
} from '@tanstack/react-table'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import Alert from '@mui/material/Alert'
import CircularProgress from '@mui/material/CircularProgress'
import Select from '@mui/material/Select'
import MenuItem from '@mui/material/MenuItem'
import FormControl from '@mui/material/FormControl'
import InputLabel from '@mui/material/InputLabel'
import Chip from '@mui/material/Chip'
import LinearProgress from '@mui/material/LinearProgress'
import Tooltip from '@mui/material/Tooltip'
import { styled, alpha } from '@mui/material'
import CheckCircleOutlinedIcon from '@mui/icons-material/CheckCircleOutlined'
import ErrorIcon from '@mui/icons-material/Error'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import NextLink from 'next/link'

import { parseFile, ParseError } from '@/lib/parser'
import { validateRows, allValid, buildRuntimeSchema } from '@/lib/validator'
import type { Operation, RowValidation, ImportResult, ChunkError, EntityConfigDoc } from '@/types/import'

const TOKEN_KEY = 'import_bearer_token'
const ACCEPTED = '.csv,.xlsx,.xls,.json'

// ── Styled helpers ────────────────────────────────────────────────────

const Card = styled(Box)(({ theme }) => ({
  background: theme.palette.background.paper,
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  padding: 24,
}))

const DropArea = styled(Box, {
  shouldForwardProp: p => p !== 'dragging',
})<{ dragging?: boolean }>(({ theme, dragging }) => ({
  border: `2px dashed ${dragging ? theme.palette.primary.main : theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  padding: '40px 24px',
  textAlign: 'center',
  cursor: 'pointer',
  transition: 'border-color 0.2s, background 0.2s',
  background: dragging ? alpha(theme.palette.primary.main, 0.04) : 'transparent',
  '&:hover': {
    borderColor: theme.palette.primary.main,
    background: alpha(theme.palette.primary.main, 0.04),
  },
}))

const TableWrapper = styled(Box)(({ theme }) => ({
  overflowX: 'auto',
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
  },
  '& td': {
    padding: '4px 6px',
    borderBottom: `1px solid ${theme.palette.divider}`,
    verticalAlign: 'middle',
  },
}))

const EditInput = styled('input')(({ theme }) => ({
  width: '100%',
  minWidth: 80,
  border: `1px solid ${theme.palette.primary.main}`,
  borderRadius: 4,
  padding: '3px 7px',
  fontSize: 13,
  fontFamily: 'inherit',
  outline: 'none',
  background: alpha(theme.palette.primary.main, 0.04),
}))

// ── Editable Cell ─────────────────────────────────────────────────────

function EditableCell({
  value, rowIndex, colKey, error, onUpdate,
}: {
  value: unknown; rowIndex: number; colKey: string; error?: string
  onUpdate: (rowIndex: number, colKey: string, newValue: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(String(value ?? ''))

  const commit = () => { onUpdate(rowIndex, colKey, draft); setEditing(false) }

  if (editing) {
    return (
      <EditInput
        autoFocus
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setEditing(false) }}
      />
    )
  }

  return (
    <Tooltip title={error ?? ''} placement="top" arrow disableHoverListener={!error}>
      <Box
        onClick={() => { setDraft(String(value ?? '')); setEditing(true) }}
        sx={{
          px: 1, py: 0.5, borderRadius: 0.5, cursor: 'text', minWidth: 60,
          border: error ? '1px solid' : '1px solid transparent',
          borderColor: error ? 'error.main' : 'transparent',
          bgcolor: error ? 'error.50' : 'transparent',
          color: error ? 'error.main' : 'text.primary',
          '&:hover': { bgcolor: 'action.hover' },
        }}
      >
        {String(value ?? '')}
      </Box>
    </Tooltip>
  )
}

// ── Main page ─────────────────────────────────────────────────────────

type ImportPhase = 'select' | 'preview' | 'importing' | 'done'

export default function ImportPage() {
  const [entityList, setEntityList] = useState<EntityConfigDoc[]>([])
  const [entityLoading, setEntityLoading] = useState(true)
  const [selectedEntity, setSelectedEntity] = useState<EntityConfigDoc | null>(null)
  const [operation, setOperation] = useState<Operation>('upsert')
  const [phase, setPhase] = useState<ImportPhase>('select')
  const [parseError, setParseError] = useState('')
  const [rows, setRows] = useState<Record<string, unknown>[]>([])
  const [validations, setValidations] = useState<RowValidation[]>([])
  const [importResult, setImportResult] = useState<ImportResult | null>(null)
  const [importError, setImportError] = useState('')
  const [unauthorizedError, setUnauthorizedError] = useState(false)
  const [dragging, setDragging] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)

  // ── Load entity list from API ──────────────────────────────────────
  useEffect(() => {
    fetch('/api/entities')
      .then(r => r.json())
      .then(d => setEntityList(d.entities ?? []))
      .catch(() => setEntityList([]))
      .finally(() => setEntityLoading(false))
  }, [])

  // Reset operation when entity changes
  const handleEntityChange = (id: string) => {
    const e = entityList.find(e => e._id === id) ?? null
    setSelectedEntity(e)
    if (e && !e.operations.includes(operation)) {
      setOperation(e.operations[0])
    }
  }

  // ── File handling ───────────────────────────────────────────────────

  const handleFile = useCallback(async (file: File) => {
    if (!selectedEntity) { setParseError('Select an entity first.'); return }
    setParseError('')
    try {
      const parsed = await parseFile(file)
      const schema = buildRuntimeSchema(selectedEntity.fields)
      const vals = validateRows(schema, parsed)
      setRows(parsed)
      setValidations(vals)
      setPhase('preview')
    } catch (e) {
      setParseError(e instanceof ParseError ? e.message : 'Failed to parse file.')
    }
  }, [selectedEntity])

  const onFileInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) handleFile(file)
    e.target.value = ''
  }

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault(); setDragging(false)
    const file = e.dataTransfer.files?.[0]
    if (file) handleFile(file)
  }

  // ── Inline editing ──────────────────────────────────────────────────

  const updateCell = useCallback((rowIndex: number, colKey: string, newValue: string) => {
    if (!selectedEntity) return
    setRows(prev => {
      const updated = prev.map((r, i) => i === rowIndex ? { ...r, [colKey]: newValue } : r)
      const schema = buildRuntimeSchema(selectedEntity.fields)
      setValidations(validateRows(schema, updated))
      return updated
    })
  }, [selectedEntity])

  // ── Table columns ───────────────────────────────────────────────────

  const columns: ColumnDef<Record<string, unknown>>[] = React.useMemo(() => {
    if (!selectedEntity) return []
    const helper = createColumnHelper<Record<string, unknown>>()

    const dataCols = selectedEntity.fields.map(f =>
      helper.accessor(row => row[f.key], {
        id: f.key,
        header: f.label + (f.required ? ' *' : ''),
        cell: ({ row, getValue }) => (
          <EditableCell
            value={getValue()}
            rowIndex={row.index}
            colKey={f.key}
            error={validations[row.index]?.errors[f.key]}
            onUpdate={updateCell}
          />
        ),
      })
    )

    const statusCol = helper.display({
      id: '_status',
      header: 'Status',
      cell: ({ row }) => {
        const v = validations[row.index]
        if (!v) return null
        return v.valid
          ? <CheckCircleOutlinedIcon sx={{ color: 'success.main', fontSize: 18 }} />
          : <Tooltip title={Object.values(v.errors).join(' · ')} arrow>
              <ErrorIcon sx={{ color: 'error.main', fontSize: 18, cursor: 'help' }} />
            </Tooltip>
      },
    })

    return [
      helper.display({ id: '_row', header: '#', cell: ({ row }) => <span style={{ color: '#999' }}>{row.index + 1}</span> }),
      ...dataCols,
      statusCol,
    ]
  }, [selectedEntity, validations, updateCell])

  const table = useReactTable({ data: rows, columns, getCoreRowModel: getCoreRowModel() })

  // ── Import ──────────────────────────────────────────────────────────

  const runImport = async () => {
    if (!selectedEntity) return
    const token = localStorage.getItem(TOKEN_KEY) ?? ''
    if (!token) { setImportError('No token found — set it in Settings.'); return }
    setPhase('importing'); setImportError(''); setUnauthorizedError(false)

    try {
      const res = await fetch('/api/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ entityId: selectedEntity._id, operation, rows, token }),
      })
      const json = await res.json()
      if (res.status === 401 || json.error === 'unauthorized') {
        setUnauthorizedError(true); setPhase('preview'); return
      }
      if (!json.success) {
        setImportError(json.error ?? 'Import failed.'); setPhase('preview'); return
      }
      setImportResult(json.result); setPhase('done')
    } catch {
      setImportError('Network error — check your connection.'); setPhase('preview')
    }
  }

  const resetAll = () => {
    setPhase('select'); setRows([]); setValidations([])
    setImportResult(null); setImportError(''); setUnauthorizedError(false); setParseError('')
  }

  const validCount = validations.filter(v => v.valid).length
  const errorCount = validations.filter(v => !v.valid).length
  const canImport = rows.length > 0 && allValid(validations) && !!selectedEntity && !!operation

  // ── Render ───────────────────────────────────────────────────────────

  return (
    <Box>
      <Typography variant="h5" sx={{ fontWeight: 700, mb: 0.5 }}>Data Import</Typography>
      <Typography sx={{ color: 'text.secondary', fontSize: 14, mb: 3 }}>
        Upload a CSV, XLSX, or JSON file, validate the data, then send it to the backend API.
      </Typography>

      {unauthorizedError && (
        <Alert severity="error" sx={{ mb: 2 }}>
          Token expired — please update your token in <strong>Settings</strong>
        </Alert>
      )}

      {/* ── Step 1: Entity + file upload ──────────────────────────────── */}
      {phase === 'select' && (
        <Card>
          {entityLoading ? (
            <CircularProgress size={24} />
          ) : entityList.length === 0 ? (
            <Alert severity="info">
              No entities configured yet.{' '}
              <NextLink href="/data-import/entities" style={{ fontWeight: 600 }}>
                Create one in the Entities tab
              </NextLink>{' '}
              before importing.
            </Alert>
          ) : (
            <>
              <Box sx={{ display: 'flex', gap: 2, mb: 3, flexWrap: 'wrap' }}>
                <FormControl size="small" sx={{ minWidth: 220 }}>
                  <InputLabel>Entity</InputLabel>
                  <Select
                    value={selectedEntity?._id ?? ''}
                    label="Entity"
                    onChange={e => handleEntityChange(e.target.value)}
                  >
                    {entityList.map(e => (
                      <MenuItem key={e._id} value={e._id}>
                        {e.label}
                        <Typography component="span" sx={{ color: 'text.secondary', fontSize: 12, ml: 1 }}>
                          {e.endpoint}
                        </Typography>
                      </MenuItem>
                    ))}
                  </Select>
                </FormControl>

                {selectedEntity && (
                  <FormControl size="small" sx={{ minWidth: 160 }}>
                    <InputLabel>Operation</InputLabel>
                    <Select
                      value={operation}
                      label="Operation"
                      onChange={e => setOperation(e.target.value as Operation)}
                    >
                      {selectedEntity.operations.map(op => (
                        <MenuItem key={op} value={op} sx={{ textTransform: 'capitalize' }}>{op}</MenuItem>
                      ))}
                    </Select>
                  </FormControl>
                )}
              </Box>

              {selectedEntity && (
                <>
                  <Box sx={{ display: 'flex', gap: 1, mb: 2, flexWrap: 'wrap' }}>
                    <Typography variant="caption" sx={{ color: 'text.secondary', mr: 0.5 }}>Expected fields:</Typography>
                    {selectedEntity.fields.map(f => (
                      <Chip
                        key={f.key}
                        label={`${f.key}${f.required ? ' *' : ''}`}
                        size="small"
                        variant="outlined"
                        sx={{ fontSize: 11 }}
                      />
                    ))}
                  </Box>

                  <DropArea
                    dragging={dragging}
                    onDragOver={e => { e.preventDefault(); setDragging(true) }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={onDrop}
                    onClick={() => fileRef.current?.click()}
                  >
                    <UploadFileIcon sx={{ fontSize: 40, color: 'primary.light', mb: 1 }} />
                    <Typography sx={{ fontWeight: 600, mb: 0.5 }}>Drop file here or click to browse</Typography>
                    <Typography variant="body2" sx={{ color: 'text.secondary' }}>Supports CSV, XLSX, XLS, JSON</Typography>
                    <input ref={fileRef} type="file" accept={ACCEPTED} hidden onChange={onFileInput} />
                  </DropArea>
                </>
              )}

              {parseError && <Alert severity="error" sx={{ mt: 2 }}>{parseError}</Alert>}
            </>
          )}
        </Card>
      )}

      {/* ── Step 2: Preview + edit ────────────────────────────────────── */}
      {(phase === 'preview' || phase === 'importing') && (
        <Box>
          <Box sx={{ display: 'flex', gap: 1.5, alignItems: 'center', mb: 2, flexWrap: 'wrap' }}>
            <Chip label={`${rows.length} rows`} size="small" />
            {validCount > 0 && <Chip icon={<CheckCircleOutlinedIcon />} label={`${validCount} valid`} color="success" size="small" variant="outlined" />}
            {errorCount > 0 && <Chip icon={<ErrorIcon />} label={`${errorCount} errors`} color="error" size="small" variant="outlined" />}
            <Box sx={{ flex: 1 }} />
            <Chip label={selectedEntity?.label ?? ''} color="primary" size="small" variant="outlined" />
            <Chip label={operation} size="small" variant="outlined" sx={{ textTransform: 'capitalize' }} />
          </Box>

          {importError && <Alert severity="error" sx={{ mb: 2 }}>{importError}</Alert>}

          <TableWrapper sx={{ maxHeight: 460, overflow: 'auto', mb: 2 }}>
            <table>
              <thead>
                {table.getHeaderGroups().map(hg => (
                  <tr key={hg.id}>
                    {hg.headers.map(h => (
                      <th key={h.id}>{flexRender(h.column.columnDef.header, h.getContext())}</th>
                    ))}
                  </tr>
                ))}
              </thead>
              <tbody>
                {table.getRowModel().rows.map(row => (
                  <tr key={row.id}>
                    {row.getVisibleCells().map(cell => (
                      <td key={cell.id}>{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableWrapper>

          {!allValid(validations) && (
            <Alert severity="warning" sx={{ mb: 2 }}>
              Fix all validation errors before importing. Click any highlighted cell to edit it.
            </Alert>
          )}

          <Box sx={{ display: 'flex', gap: 1.5 }}>
            <Button variant="contained" disableElevation disabled={!canImport || phase === 'importing'} onClick={runImport}>
              {phase === 'importing'
                ? <><CircularProgress size={14} color="inherit" sx={{ mr: 1 }} />Importing…</>
                : 'Run Import'}
            </Button>
            <Button variant="outlined" onClick={resetAll} disabled={phase === 'importing'}>Start Over</Button>
          </Box>

          {phase === 'importing' && <LinearProgress sx={{ mt: 2, borderRadius: 1 }} />}
        </Box>
      )}

      {/* ── Step 3: Result ────────────────────────────────────────────── */}
      {phase === 'done' && importResult && (
        <Card>
          <Alert
            severity={importResult.failedRows === 0 ? 'success' : importResult.successRows === 0 ? 'error' : 'warning'}
            sx={{ mb: 3 }}
          >
            {importResult.failedRows === 0
              ? `All ${importResult.successRows} rows imported successfully.`
              : `${importResult.successRows} succeeded, ${importResult.failedRows} failed.`}
          </Alert>

          <Box sx={{ display: 'flex', gap: 3, mb: 3, flexWrap: 'wrap' }}>
            {[
              { label: 'Total',     value: importResult.totalRows,   color: 'text.primary' },
              { label: 'Succeeded', value: importResult.successRows, color: 'success.main' },
              { label: 'Failed',    value: importResult.failedRows,  color: importResult.failedRows > 0 ? 'error.main' : 'text.primary' },
            ].map(stat => (
              <Box key={stat.label} sx={{ textAlign: 'center' }}>
                <Typography variant="h4" sx={{ fontWeight: 700, color: stat.color }}>{stat.value}</Typography>
                <Typography variant="caption" sx={{ color: 'text.secondary' }}>{stat.label}</Typography>
              </Box>
            ))}
          </Box>

          {importResult.errors.length > 0 && (
            <Box sx={{ mb: 2 }}>
              <Typography sx={{ fontWeight: 600, fontSize: 13, mb: 1 }}>Chunk errors</Typography>
              {importResult.errors.map((e: ChunkError, i) => (
                <Alert key={i} severity="error" sx={{ mb: 0.5, py: 0 }}>
                  Chunk {e.chunkIndex + 1}: {e.message}
                </Alert>
              ))}
            </Box>
          )}

          <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mb: 2 }}>
            History ID: {importResult.historyId}
          </Typography>

          <Button variant="outlined" onClick={resetAll}>Import Another File</Button>
        </Card>
      )}
    </Box>
  )
}
