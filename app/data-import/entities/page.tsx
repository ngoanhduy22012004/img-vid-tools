'use client'
import React, { useEffect, useState, useCallback } from 'react'
import { useForm, useFieldArray, Controller, useWatch, type Resolver } from 'react-hook-form'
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
import type { EntityConfigDoc, Operation, FieldType, ArrayItemType } from '@/types/import'

// ── Constants ─────────────────────────────────────────────────────────

const OPERATIONS: Operation[] = ['create', 'update', 'upsert', 'delete']

const ALL_FIELD_TYPES: { value: FieldType; label: string; description: string }[] = [
  { value: 'string',   label: 'String',   description: 'Plain text' },
  { value: 'integer',  label: 'Integer',  description: 'Whole number' },
  { value: 'float',    label: 'Float',    description: 'Decimal number' },
  { value: 'boolean',  label: 'Boolean',  description: 'true / false' },
  { value: 'email',    label: 'Email',    description: 'Valid email address' },
  { value: 'url',      label: 'URL',      description: 'Absolute URL' },
  { value: 'date',     label: 'Date',     description: 'YYYY-MM-DD' },
  { value: 'datetime', label: 'Datetime', description: 'ISO 8601 datetime' },
  { value: 'json',     label: 'JSON',     description: 'Object or array' },
  { value: 'array',    label: 'Array',    description: 'List of values' },
  { value: 'any',      label: 'Any',      description: 'No validation' },
]

// Which types expose extra constraint fields
const TYPE_OPTIONS: Record<FieldType, readonly string[]> = {
  string:   ['min', 'max', 'pattern', 'enumValues'],
  integer:  ['min', 'max'],
  float:    ['min', 'max'],
  boolean:  [],
  email:    [],
  url:      [],
  date:     [],
  datetime: [],
  json:     [],
  array:    ['separator', 'itemType'],
  any:      [],
}

// ── Form schema ───────────────────────────────────────────────────────

const FieldSchema = z.object({
  key:        z.string().min(1, 'Required').regex(/^\w+$/, 'Letters, numbers & underscore only'),
  label:      z.string().min(1, 'Required'),
  type:       z.enum(['string', 'integer', 'float', 'boolean', 'email', 'url', 'date', 'datetime', 'json', 'array', 'any']),
  required:   z.boolean(),
  min:        z.string().optional(),
  max:        z.string().optional(),
  pattern:    z.string().optional(),
  enumValues: z.string().optional(),
  separator:  z.string().optional(),
  itemType:   z.enum(['string', 'integer', 'float']).optional(),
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
  min: '', max: '', pattern: '', enumValues: '', separator: '', itemType: 'string',
}

const DEFAULT_VALUES: EntityFormValues = {
  label: '', endpoint: '/', operations: ['upsert'], upsertKey: '', chunkSize: 100,
  fields: [{ ...EMPTY_FIELD }],
}

// ── Styled components ─────────────────────────────────────────────────

const EntityTable = styled('table')(({ theme }) => ({
  width: '100%', borderCollapse: 'collapse', fontSize: 13,
  '& th': {
    background: theme.palette.grey[50], padding: '10px 14px',
    textAlign: 'left', fontWeight: 600,
    borderBottom: `1px solid ${theme.palette.divider}`, whiteSpace: 'nowrap',
  },
  '& td': { padding: '10px 14px', borderBottom: `1px solid ${theme.palette.divider}`, verticalAlign: 'middle' },
  '& tr:last-child td': { borderBottom: 'none' },
}))

const TableWrap = styled(Box)(({ theme }) => ({
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius, overflow: 'hidden',
}))

const FieldCard = styled(Box)(({ theme }) => ({
  border: `1px solid ${theme.palette.divider}`,
  borderRadius: theme.shape.borderRadius,
  padding: '12px 16px',
  marginBottom: 8,
  background: theme.palette.background.paper,
}))

const OptionsRow = styled(Box)(({ theme }) => ({
  marginTop: 12,
  paddingTop: 12,
  borderTop: `1px dashed ${theme.palette.divider}`,
  display: 'flex',
  gap: 12,
  flexWrap: 'wrap',
}))

// const TypeBadge = styled(Box)(({ theme }) => ({
//   display: 'inline-flex',
//   alignItems: 'center',
//   padding: '2px 8px',
//   borderRadius: 4,
//   fontSize: 11,
//   fontWeight: 600,
//   background: alpha(theme.palette.primary.main, 0.1),
//   color: theme.palette.primary.main,
//   fontFamily: 'monospace',
// }))

// ── Field card sub-component ──────────────────────────────────────────

function FieldCardRow({
  index,
  control,
  register,
  errors,
  onRemove,
  canRemove,
}: {
  index: number
  control: ReturnType<typeof useForm<EntityFormValues>>['control']
  register: ReturnType<typeof useForm<EntityFormValues>>['register']
  errors: ReturnType<typeof useForm<EntityFormValues>>['formState']['errors']
  onRemove: () => void
  canRemove: boolean
}) {
  const type = useWatch({ control, name: `fields.${index}.type` }) as FieldType
  const options = TYPE_OPTIONS[type] ?? []
  const fieldErrors = errors.fields?.[index]

  return (
    <FieldCard>
      {/* ── Top row: always visible ─── */}
      <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr 160px auto auto', gap: 1.5, alignItems: 'flex-start' }}>
        <TextField
          size="small" label="Key *" placeholder="e.g. slug"
          error={!!fieldErrors?.key} helperText={fieldErrors?.key?.message}
          {...register(`fields.${index}.key`)}
        />
        <TextField
          size="small" label="Label *" placeholder="e.g. Slug"
          error={!!fieldErrors?.label} helperText={fieldErrors?.label?.message}
          {...register(`fields.${index}.label`)}
        />

        <Controller
          name={`fields.${index}.type`}
          control={control}
          render={({ field }) => (
            <FormControl size="small" fullWidth>
              <InputLabel>Type</InputLabel>
              <Select label="Type" {...field}>
                {ALL_FIELD_TYPES.map(t => (
                  <MenuItem key={t.value} value={t.value}>
                    <Box>
                      <Box sx={{ fontWeight: 600, fontSize: 13 }}>{t.label}</Box>
                      <Box sx={{ fontSize: 11, color: 'text.secondary' }}>{t.description}</Box>
                    </Box>
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}
        />

        <Controller
          name={`fields.${index}.required`}
          control={control}
          render={({ field }) => (
            <FormControlLabel
              label="Required"
              sx={{ m: 0, whiteSpace: 'nowrap' }}
              control={
                <Checkbox size="small" checked={field.value} onChange={e => field.onChange(e.target.checked)} />
              }
            />
          )}
        />

        <Tooltip title="Remove field">
          <span>
            <IconButton size="small" color="error" onClick={onRemove} disabled={!canRemove}>
              <DeleteIcon fontSize="small" />
            </IconButton>
          </span>
        </Tooltip>
      </Box>

      {/* ── Options row: appears based on type ─── */}
      {options.length > 0 && (
        <OptionsRow>
          {options.includes('min') && (
            <TextField
              size="small" label={type === 'string' ? 'Min length' : 'Min value'}
              placeholder="—" type="number" sx={{ width: 120 }}
              {...register(`fields.${index}.min`)}
            />
          )}
          {options.includes('max') && (
            <TextField
              size="small" label={type === 'string' ? 'Max length' : 'Max value'}
              placeholder="—" type="number" sx={{ width: 120 }}
              {...register(`fields.${index}.max`)}
            />
          )}
          {options.includes('pattern') && (
            <TextField
              size="small" label="Pattern (regex)"
              placeholder="e.g. ^[a-z0-9-]+$" sx={{ flex: 1, minWidth: 180 }}
              {...register(`fields.${index}.pattern`)}
            />
          )}
          {options.includes('enumValues') && (
            <TextField
              size="small" label="Allowed values"
              placeholder="e.g. draft, published, archived"
              helperText="Comma-separated. Overrides pattern when set."
              sx={{ flex: 1, minWidth: 220 }}
              {...register(`fields.${index}.enumValues`)}
            />
          )}
          {options.includes('separator') && (
            <TextField
              size="small" label="Separator"
              placeholder="," sx={{ width: 100 }}
              helperText='Default: ","'
              {...register(`fields.${index}.separator`)}
            />
          )}
          {options.includes('itemType') && (
            <Controller
              name={`fields.${index}.itemType`}
              control={control}
              render={({ field }) => (
                <FormControl size="small" sx={{ width: 140 }}>
                  <InputLabel>Item type</InputLabel>
                  <Select label="Item type" {...field} value={field.value ?? 'string'}>
                    <MenuItem value="string">string</MenuItem>
                    <MenuItem value="integer">integer</MenuItem>
                    <MenuItem value="float">float</MenuItem>
                  </Select>
                </FormControl>
              )}
            />
          )}
        </OptionsRow>
      )}

      {options.length === 0 && type !== 'string' && (
        <Box sx={{ mt: 1.5, pt: 1.5, borderTop: '1px dashed', borderColor: 'divider' }}>
          <Typography variant="caption" sx={{ color: 'text.secondary' }}>
            No additional constraints for{' '}
            <Box component="span" sx={{ display: 'inline', px: 0.8, py: 0.2, borderRadius: 0.5, fontSize: 11, fontWeight: 700, bgcolor: 'primary.50', color: 'primary.main', fontFamily: 'monospace' }}>{type}</Box>
            {type === 'boolean'  && ' — accepts true/false, yes/no, 1/0'}
            {type === 'email'    && ' — validates email format'}
            {type === 'url'      && ' — validates absolute URL format'}
            {type === 'date'     && ' — expects YYYY-MM-DD'}
            {type === 'datetime' && ' — expects ISO 8601 (e.g. 2024-01-31T10:00:00Z)'}
            {type === 'json'     && ' — parses JSON from string if needed'}
            {type === 'any'      && ' — passes through without validation'}
          </Typography>

        </Box>
      )}
    </FieldCard>
  )
}

// ── Main page ─────────────────────────────────────────────────────────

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
    register, handleSubmit, control, reset,
    formState: { errors },
  } = useForm<EntityFormValues>({
    resolver: zodResolver(EntityFormSchema) as Resolver<EntityFormValues>,
    defaultValues: DEFAULT_VALUES,
  })

  const { fields: fieldArray, append, remove } = useFieldArray({ control, name: 'fields' })

  // ── Load ──────────────────────────────────────────────────────────────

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
      fields: entity.fields.map(f => ({
        key:        f.key,
        label:      f.label,
        type:       f.type,
        required:   f.required,
        min:        f.min != null ? String(f.min) : '',
        max:        f.max != null ? String(f.max) : '',
        pattern:    f.pattern ?? '',
        enumValues: f.enumValues ?? '',
        separator:  f.separator ?? '',
        itemType:   (f.itemType ?? 'string') as ArrayItemType,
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
        key:      f.key,
        label:    f.label,
        type:     f.type,
        required: f.required,
        ...(f.min         ? { min: Number(f.min) }       : {}),
        ...(f.max         ? { max: Number(f.max) }       : {}),
        ...(f.pattern     ? { pattern: f.pattern }       : {}),
        ...(f.enumValues  ? { enumValues: f.enumValues } : {}),
        ...(f.separator   ? { separator: f.separator }   : {}),
        ...(f.itemType    ? { itemType: f.itemType }     : {}),
      })),
    }
    try {
      const url    = editingId ? `/api/entities/${editingId}` : '/api/entities'
      const method = editingId ? 'PUT' : 'POST'
      const res    = await fetch(url, {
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
      <Box sx={{ display: 'flex', alignItems: 'flex-start', mb: 3, gap: 2 }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant="h5" sx={{ fontWeight: 700, mb: 0.5 }}>Entities</Typography>
          <Typography sx={{ color: 'text.secondary', fontSize: 14 }}>
            Define the entity types you can import. Each maps to a backend API endpoint with typed, validated fields.
          </Typography>
        </Box>
        <Button variant="contained" disableElevation startIcon={<AddIcon />} onClick={openCreate}>
          Add Entity
        </Button>
      </Box>

      {fetchError && <Alert severity="error" sx={{ mb: 2 }}>{fetchError}</Alert>}
      {loading   && <CircularProgress size={24} />}

      {!loading && entities.length === 0 && (
        <Alert severity="info">
          No entities yet. Click <strong>Add Entity</strong> to create your first one.
        </Alert>
      )}

      {!loading && entities.length > 0 && (
        <TableWrap>
          <EntityTable>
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
                  <td>
                    <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                      {e.fields.map(f => (
                        <Tooltip key={f.key} title={`${f.type}${f.required ? ' · required' : ''}`} arrow>
                          <Chip
                            label={f.key}
                            size="small"
                            variant={f.required ? 'filled' : 'outlined'}
                            color={f.required ? 'primary' : 'default'}
                            sx={{ fontSize: 11 }}
                          />
                        </Tooltip>
                      ))}
                    </Box>
                  </td>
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
          </EntityTable>
        </TableWrap>
      )}

      {/* ── Create / Edit dialog ─────────────────────────────────────── */}
      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle sx={{ fontWeight: 700 }}>
          {editingId ? 'Edit Entity' : 'New Entity'}
        </DialogTitle>
        <DialogContent dividers>
          <Box component="form" id="entity-form" onSubmit={handleSubmit(onSubmit)}>

            {/* ── Basic info ─── */}
            <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2, mb: 3 }}>
              <TextField
                label="Label" size="small" fullWidth placeholder="e.g. Products"
                error={!!errors.label} helperText={errors.label?.message}
                {...register('label')}
              />
              <TextField
                label="API Endpoint" size="small" fullWidth placeholder="e.g. /products"
                error={!!errors.endpoint} helperText={errors.endpoint?.message}
                {...register('endpoint')}
              />
              <TextField
                label="Upsert Key" size="small" fullWidth
                placeholder="Field used to match existing records, e.g. slug"
                error={!!errors.upsertKey} helperText={errors.upsertKey?.message}
                {...register('upsertKey')}
              />
              <TextField
                label="Chunk Size" size="small" fullWidth type="number" placeholder="100"
                error={!!errors.chunkSize}
                helperText={errors.chunkSize?.message ?? 'Number of rows sent per API request'}
                {...register('chunkSize')}
              />
            </Box>

            {/* ── Operations ─── */}
            <Box sx={{ mb: 3 }}>
              <Typography sx={{ fontWeight: 600, fontSize: 13, mb: 1 }}>
                Allowed Operations
                {errors.operations && (
                  <Typography component="span" sx={{ color: 'error.main', fontSize: 12, ml: 1 }}>
                    — {(errors.operations as { message?: string }).message}
                  </Typography>
                )}
              </Typography>
              <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                {OPERATIONS.map(op => (
                  <Controller
                    key={op}
                    name="operations"
                    control={control}
                    render={({ field }) => (
                      <FormControlLabel
                        label={op}
                        sx={{ textTransform: 'capitalize', m: 0, mr: 1 }}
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

            {/* ── Fields ─── */}
            <Box sx={{ display: 'flex', alignItems: 'center', mb: 2, gap: 2 }}>
              <Typography sx={{ fontWeight: 600, fontSize: 13 }}>
                Fields
                {errors.fields?.root && (
                  <Typography component="span" sx={{ color: 'error.main', fontSize: 12, ml: 1 }}>
                    — {errors.fields.root.message}
                  </Typography>
                )}
              </Typography>
              <Button size="small" startIcon={<AddIcon />} onClick={() => append({ ...EMPTY_FIELD })}>
                Add Field
              </Button>
            </Box>

            {fieldArray.map((f, i) => (
              <FieldCardRow
                key={f.id}
                index={i}
                control={control}
                register={register}
                errors={errors}
                onRemove={() => remove(i)}
                canRemove={fieldArray.length > 1}
              />
            ))}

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
          <Button
            variant="contained" color="error" disableElevation
            onClick={() => deleteConfirm && handleDelete(deleteConfirm)}
          >
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
