'use client'
import React, { useEffect, useState, useCallback } from 'react'
import { useForm, useFieldArray, Controller, type Resolver } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import Box from '@mui/material/Box'
import Typography from '@mui/material/Typography'
import Button from '@mui/material/Button'
import Alert from '@mui/material/Alert'
import CircularProgress from '@mui/material/CircularProgress'
import Dialog from '@mui/material/Dialog'
import DialogTitle from '@mui/material/DialogTitle'
import DialogContent from '@mui/material/DialogContent'
import DialogActions from '@mui/material/DialogActions'
import TextField from '@mui/material/TextField'
import Select from '@mui/material/Select'
import MenuItem from '@mui/material/MenuItem'
import FormControl from '@mui/material/FormControl'
import InputLabel from '@mui/material/InputLabel'
import FormControlLabel from '@mui/material/FormControlLabel'
import Checkbox from '@mui/material/Checkbox'
import Chip from '@mui/material/Chip'
import IconButton from '@mui/material/IconButton'
import Tooltip from '@mui/material/Tooltip'
import Divider from '@mui/material/Divider'
import { styled } from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import DeleteIcon from '@mui/icons-material/Delete'
import EditIcon from '@mui/icons-material/Edit'
import type { EntityConfigDoc, Operation, FieldType } from '@/types/import'

// ── Form schema ───────────────────────────────────────────────────────

const OPERATIONS: Operation[] = ['create', 'update', 'upsert', 'delete']

const FieldSchema = z.object({
  key:        z.string().min(1, 'Required').regex(/^\w+$/, 'Letters, numbers, underscore only'),
  label:      z.string().min(1, 'Required'),
  type:       z.enum(['string', 'number', 'boolean']),
  required:   z.boolean(),
  min:        z.string().optional(),
  max:        z.string().optional(),
  pattern:    z.string().optional(),
  enumValues: z.string().optional(),
})

const EntityFormSchema = z.object({
  label:      z.string().min(1, 'Label is required'),
  endpoint:   z.string().min(1, 'Endpoint is required').startsWith('/', 'Must start with /'),
  operations: z.array(z.enum(['create', 'update', 'upsert', 'delete'])).min(1, 'Select at least one'),
  upsertKey:  z.string().min(1, 'Upsert key is required'),
  chunkSize:  z.coerce.number().min(1, 'Min 1').max(1000, 'Max 1000'),
  fields:     z.array(FieldSchema).min(1, 'Add at least one field'),
})

type EntityFormValues = z.infer<typeof EntityFormSchema>

const EMPTY_FIELD: EntityFormValues['fields'][number] = {
  key: '', label: '', type: 'string', required: false,
  min: '', max: '', pattern: '', enumValues: '',
}

const DEFAULT_VALUES: EntityFormValues = {
  label: '', endpoint: '/', operations: ['upsert'], upsertKey: '', chunkSize: 100, fields: [{ ...EMPTY_FIELD }],
}

// ── Styled ────────────────────────────────────────────────────────────

const TableEl = styled('table')(({ theme }) => ({
  width: '100%', borderCollapse: 'collapse', fontSize: 13,
  '& th': {
    background: theme.palette.grey[50], padding: '10px 14px',
    textAlign: 'left', fontWeight: 600,
    borderBottom: `1px solid ${theme.palette.divider}`, whiteSpace: 'nowrap',
  },
  '& td': { padding: '10px 14px', borderBottom: `1px solid ${theme.palette.divider}`, verticalAlign: 'middle' },
  '& tr:last-child td': { borderBottom: 'none' },
}))

const TableWrapper = styled(Box)(({ theme }) => ({
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius, overflow: 'hidden',
}))

const FieldRow = styled(Box)(({ theme }) => ({
  display: 'grid',
  gridTemplateColumns: '1fr 1fr 110px 60px 80px 80px 1fr 1fr 40px',
  gap: 8,
  alignItems: 'center',
  padding: '8px 0',
  borderBottom: `1px solid ${theme.palette.divider}`,
  '&:last-child': { borderBottom: 'none' },
}))

// ── Main component ────────────────────────────────────────────────────

export default function EntitiesPage() {
  const [entities, setEntities] = useState<EntityConfigDoc[]>([])
  const [loading, setLoading] = useState(true)
  const [fetchError, setFetchError] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deleteConfirm, setDeleteConfirm] = useState<string | null>(null)

  const {
    register, handleSubmit, control, reset, watch,
    formState: { errors },
  } = useForm<EntityFormValues>({
    resolver: zodResolver(EntityFormSchema) as Resolver<EntityFormValues>,
    defaultValues: DEFAULT_VALUES,
  })

  const { fields: fieldArray, append, remove } = useFieldArray({ control, name: 'fields' })
  const watchedFields = watch('fields')
  const watchedOperations = watch('operations')

  // ── Load ─────────────────────────────────────────────────────────────

  const loadEntities = useCallback(async () => {
    setLoading(true); setFetchError('')
    try {
      const res = await fetch('/api/entities')
      const json = await res.json()
      setEntities(json.entities ?? [])
    } catch { setFetchError('Failed to load entities.') }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { loadEntities() }, [loadEntities])

  // ── Open form ─────────────────────────────────────────────────────────

  const openCreate = () => {
    setEditingId(null); setSaveError('')
    reset(DEFAULT_VALUES)
    setDialogOpen(true)
  }

  const openEdit = (entity: EntityConfigDoc) => {
    setEditingId(entity._id); setSaveError('')
    reset({
      label:      entity.label,
      endpoint:   entity.endpoint,
      operations: entity.operations,
      upsertKey:  entity.upsertKey,
      chunkSize:  entity.chunkSize,
      fields:     entity.fields.map(f => ({
        key:        f.key,
        label:      f.label,
        type:       f.type,
        required:   f.required,
        min:        f.min != null ? String(f.min) : '',
        max:        f.max != null ? String(f.max) : '',
        pattern:    f.pattern ?? '',
        enumValues: f.enumValues ?? '',
      })),
    })
    setDialogOpen(true)
  }

  // ── Save ──────────────────────────────────────────────────────────────

  const onSubmit = async (data: EntityFormValues) => {
    setSaving(true); setSaveError('')

    const payload = {
      ...data,
      fields: data.fields.map(f => ({
        key:        f.key,
        label:      f.label,
        type:       f.type as FieldType,
        required:   f.required,
        min:        f.min !== '' && f.min !== undefined ? Number(f.min) : undefined,
        max:        f.max !== '' && f.max !== undefined ? Number(f.max) : undefined,
        pattern:    f.pattern || undefined,
        enumValues: f.enumValues || undefined,
      })),
    }

    try {
      const url  = editingId ? `/api/entities/${editingId}` : '/api/entities'
      const method = editingId ? 'PUT' : 'POST'
      const res  = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const json = await res.json()
      if (!res.ok) { setSaveError(json.error ?? 'Save failed.'); setSaving(false); return }
      setDialogOpen(false)
      loadEntities()
    } catch { setSaveError('Network error.') }
    finally { setSaving(false) }
  }

  // ── Delete ────────────────────────────────────────────────────────────

  const handleDelete = async (id: string) => {
    await fetch(`/api/entities/${id}`, { method: 'DELETE' })
    setDeleteConfirm(null)
    loadEntities()
  }

  // ── Render ────────────────────────────────────────────────────────────

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', mb: 3, gap: 2 }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h5" sx={{ fontWeight: 700, mb: 0.5 }}>Entities</Typography>
          <Typography sx={{ color: 'text.secondary', fontSize: 14 }}>
            Define the entity types you can import — each maps to a backend API endpoint.
          </Typography>
        </Box>
        <Button variant="contained" disableElevation startIcon={<AddIcon />} onClick={openCreate}>
          Add Entity
        </Button>
      </Box>

      {fetchError && <Alert severity="error" sx={{ mb: 2 }}>{fetchError}</Alert>}
      {loading && <CircularProgress size={24} />}

      {!loading && entities.length === 0 && (
        <Alert severity="info">
          No entities yet. Click <strong>Add Entity</strong> to create your first one.
        </Alert>
      )}

      {!loading && entities.length > 0 && (
        <TableWrapper>
          <TableEl>
            <thead>
              <tr>
                <th>Label</th>
                <th>Endpoint</th>
                <th>Operations</th>
                <th>Upsert Key</th>
                <th>Chunk</th>
                <th>Fields</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {entities.map(e => (
                <tr key={e._id}>
                  <td><strong>{e.label}</strong></td>
                  <td><code style={{ fontSize: 12 }}>{e.endpoint}</code></td>
                  <td>
                    <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                      {e.operations.map(op => (
                        <Chip key={op} label={op} size="small" variant="outlined" sx={{ textTransform: 'capitalize', fontSize: 11 }} />
                      ))}
                    </Box>
                  </td>
                  <td><code style={{ fontSize: 12 }}>{e.upsertKey}</code></td>
                  <td>{e.chunkSize}</td>
                  <td>{e.fields.length} field{e.fields.length !== 1 ? 's' : ''}</td>
                  <td>
                    <Box sx={{ display: 'flex', gap: 0.5 }}>
                      <Tooltip title="Edit">
                        <IconButton size="small" onClick={() => openEdit(e)}><EditIcon fontSize="small" /></IconButton>
                      </Tooltip>
                      <Tooltip title="Delete">
                        <IconButton size="small" color="error" onClick={() => setDeleteConfirm(e._id)}>
                          <DeleteIcon fontSize="small" />
                        </IconButton>
                      </Tooltip>
                    </Box>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableEl>
        </TableWrapper>
      )}

      {/* ── Create / Edit dialog ─────────────────────────────────────── */}
      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="lg" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>
          {editingId ? 'Edit Entity' : 'New Entity'}
        </DialogTitle>
        <DialogContent dividers>
          <Box component="form" id="entity-form" onSubmit={handleSubmit(onSubmit)}>

            {/* Basic info */}
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2, mb: 3 }}>
              <TextField
                label="Label" size="small" fullWidth
                placeholder="e.g. Products"
                error={!!errors.label} helperText={errors.label?.message}
                {...register('label')}
              />
              <TextField
                label="API Endpoint" size="small" fullWidth
                placeholder="e.g. /products"
                error={!!errors.endpoint} helperText={errors.endpoint?.message}
                {...register('endpoint')}
              />
              <TextField
                label="Upsert Key" size="small" fullWidth
                placeholder="Field that identifies a unique record, e.g. slug"
                error={!!errors.upsertKey} helperText={errors.upsertKey?.message}
                {...register('upsertKey')}
              />
              <TextField
                label="Chunk Size" size="small" fullWidth type="number"
                placeholder="100"
                error={!!errors.chunkSize} helperText={errors.chunkSize?.message ?? 'Rows per API request'}
                {...register('chunkSize')}
              />
            </Box>

            {/* Operations */}
            <Box sx={{ mb: 3 }}>
              <Typography sx={{ fontWeight: 600, fontSize: 13, mb: 1 }}>
                Allowed Operations
                {errors.operations && (
                  <Typography component="span" sx={{ color: 'error.main', fontSize: 12, ml: 1 }}>
                    {errors.operations.message}
                  </Typography>
                )}
              </Typography>
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                {OPERATIONS.map(op => (
                  <Controller
                    key={op}
                    name="operations"
                    control={control}
                    render={({ field }) => (
                      <FormControlLabel
                        label={op}
                        sx={{ textTransform: 'capitalize', m: 0 }}
                        control={
                          <Checkbox
                            size="small"
                            checked={field.value.includes(op)}
                            onChange={e => {
                              const next = e.target.checked
                                ? [...field.value, op]
                                : field.value.filter((v: string) => v !== op)
                              field.onChange(next)
                            }}
                          />
                        }
                      />
                    )}
                  />
                ))}
              </Box>
            </Box>

            <Divider sx={{ mb: 3 }} />

            {/* Fields */}
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 1.5, gap: 2 }}>
              <Typography sx={{ fontWeight: 600, fontSize: 13 }}>
                Fields
                {errors.fields?.root && (
                  <Typography component="span" sx={{ color: 'error.main', fontSize: 12, ml: 1 }}>
                    {errors.fields.root.message}
                  </Typography>
                )}
              </Typography>
              <Button
                size="small" startIcon={<AddIcon />}
                onClick={() => append({ ...EMPTY_FIELD })}
              >
                Add Field
              </Button>
            </Box>

            {/* Column headers */}
            <FieldRow sx={{ borderBottom: '2px solid', borderColor: 'divider', pb: 0.5, mb: 0 }}>
              {['Key *', 'Label *', 'Type', 'Req.', 'Min', 'Max', 'Pattern (regex)', 'Enum values', ''].map(h => (
                <Typography key={h} variant="caption" sx={{ fontWeight: 600, color: 'text.secondary' }}>{h}</Typography>
              ))}
            </FieldRow>

            {fieldArray.map((f, i) => {
              const fieldType = watchedFields?.[i]?.type ?? 'string'
              return (
                <FieldRow key={f.id}>
                  <TextField
                    size="small" placeholder="key" fullWidth
                    error={!!errors.fields?.[i]?.key}
                    helperText={errors.fields?.[i]?.key?.message}
                    {...register(`fields.${i}.key`)}
                  />
                  <TextField
                    size="small" placeholder="Label" fullWidth
                    error={!!errors.fields?.[i]?.label}
                    helperText={errors.fields?.[i]?.label?.message}
                    {...register(`fields.${i}.label`)}
                  />
                  <FormControl size="small" fullWidth>
                    <Select defaultValue="string" {...register(`fields.${i}.type`)}>
                      <MenuItem value="string">string</MenuItem>
                      <MenuItem value="number">number</MenuItem>
                      <MenuItem value="boolean">boolean</MenuItem>
                    </Select>
                  </FormControl>
                  <Controller
                    name={`fields.${i}.required`}
                    control={control}
                    render={({ field }) => (
                      <Checkbox size="small" checked={field.value} onChange={e => field.onChange(e.target.checked)} />
                    )}
                  />
                  <TextField
                    size="small" placeholder="—" type="number" fullWidth
                    disabled={fieldType === 'boolean'}
                    {...register(`fields.${i}.min`)}
                  />
                  <TextField
                    size="small" placeholder="—" type="number" fullWidth
                    disabled={fieldType === 'boolean'}
                    {...register(`fields.${i}.max`)}
                  />
                  <TextField
                    size="small" placeholder="^[a-z]+$" fullWidth
                    disabled={fieldType !== 'string'}
                    {...register(`fields.${i}.pattern`)}
                  />
                  <TextField
                    size="small" placeholder="a, b, c" fullWidth
                    disabled={fieldType !== 'string'}
                    {...register(`fields.${i}.enumValues`)}
                  />
                  <IconButton size="small" color="error" onClick={() => remove(i)} disabled={fieldArray.length === 1}>
                    <DeleteIcon fontSize="small" />
                  </IconButton>
                </FieldRow>
              )
            })}

            <Typography variant="caption" sx={{ color: 'text.secondary', display: 'block', mt: 1 }}>
              Min/Max: for strings = character length; for numbers = value range.
              Enum values: comma-separated allowed values (strings only).
            </Typography>

            {saveError && <Alert severity="error" sx={{ mt: 2 }}>{saveError}</Alert>}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
          <Button
            type="submit" form="entity-form" variant="contained" disableElevation
            disabled={saving}
            startIcon={saving ? <CircularProgress size={14} color="inherit" /> : undefined}
          >
            {editingId ? 'Save Changes' : 'Create Entity'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* ── Delete confirmation ───────────────────────────────────────── */}
      <Dialog open={!!deleteConfirm} onClose={() => setDeleteConfirm(null)} maxWidth="xs" fullWidth>
        <DialogTitle>Delete Entity?</DialogTitle>
        <DialogContent>
          <Typography>
            This removes the entity definition. Existing import history and snapshots are not affected.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteConfirm(null)}>Cancel</Button>
          <Button variant="contained" color="error" disableElevation onClick={() => deleteConfirm && handleDelete(deleteConfirm)}>
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
