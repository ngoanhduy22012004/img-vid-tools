import { z } from 'zod'
import type { RowValidation, DynamicFieldDef } from '@/types/import'

export function validateRow(
  schema: z.ZodObject<z.ZodRawShape>,
  row: Record<string, unknown>
): RowValidation {
  const result = schema.safeParse(row)
  if (result.success) return { valid: true, errors: {} }

  const errors: Record<string, string> = {}
  for (const issue of result.error.issues) {
    const field = issue.path.join('.')
    errors[field] = issue.message
  }
  return { valid: false, errors }
}

export function validateRows(
  schema: z.ZodObject<z.ZodRawShape>,
  rows: Record<string, unknown>[]
): RowValidation[] {
  return rows.map((row) => validateRow(schema, row))
}

export function allValid(validations: RowValidation[]): boolean {
  return validations.every((v) => v.valid)
}

// ── Runtime schema builder ────────────────────────────────────────────

export function buildRuntimeSchema(fields: DynamicFieldDef[]): z.ZodObject<z.ZodRawShape> {
  const shape: Record<string, z.ZodTypeAny> = {}

  for (const field of fields) {
    let schema: z.ZodTypeAny

    switch (field.type) {

      case 'integer': {
        let s = z.coerce.number().int('Must be a whole number (no decimals)')
        if (field.min !== undefined) s = s.min(field.min, `Min value is ${field.min}`)
        if (field.max !== undefined) s = s.max(field.max, `Max value is ${field.max}`)
        schema = s
        break
      }

      case 'float': {
        let s = z.coerce.number()
        if (field.min !== undefined) s = s.min(field.min, `Min value is ${field.min}`)
        if (field.max !== undefined) s = s.max(field.max, `Max value is ${field.max}`)
        schema = s
        break
      }

      case 'boolean': {
        // Coerce common spreadsheet/CSV representations
        schema = z.preprocess((val) => {
          if (typeof val === 'boolean') return val
          if (val === 1 || val === 0) return val !== 0
          const lower = String(val).toLowerCase().trim()
          if (['true', '1', 'yes', 'on'].includes(lower))  return true
          if (['false', '0', 'no', 'off', ''].includes(lower)) return false
          return val
        }, z.boolean({ error: 'Must be true/false, yes/no, or 1/0' }))
        break
      }

      case 'email': {
        schema = z.string().email('Invalid email address')
        break
      }

      case 'url': {
        schema = z.string().url('Invalid URL — must be absolute (include https://)')
        break
      }

      case 'date': {
        schema = z.string().date('Must be a date in YYYY-MM-DD format')
        break
      }

      case 'datetime': {
        schema = z.string().datetime({ message: 'Must be an ISO 8601 datetime (e.g. 2024-01-31T10:00:00Z)' })
        break
      }

      case 'json': {
        schema = z.preprocess((val) => {
          if (typeof val !== 'string') return val
          try { return JSON.parse(val) } catch { return val }
        }, z.any().refine(
          (v) => typeof v === 'object' && v !== null,
          'Must be a valid JSON object or array'
        ))
        break
      }

      case 'array': {
        const sep = field.separator || ','
        const itemSchema: z.ZodTypeAny =
          field.itemType === 'integer' ? z.coerce.number().int() :
          field.itemType === 'float'   ? z.coerce.number() :
          z.string()
        schema = z.preprocess((val) => {
          if (Array.isArray(val)) return val
          if (typeof val === 'string') return val.split(sep).map(s => s.trim()).filter(Boolean)
          return [val]
        }, z.array(itemSchema, { error: `Must be an array or ${sep}-separated values` }))
        break
      }

      case 'any': {
        schema = z.any()
        break
      }

      default: { // 'string'
        const values = field.enumValues
          ? field.enumValues.split(',').map(v => v.trim()).filter(Boolean)
          : []

        if (values.length >= 2) {
          schema = z.enum(values as [string, ...string[]])
        } else {
          let s = z.string()
          if (field.min !== undefined) s = s.min(field.min, `Min ${field.min} character${field.min !== 1 ? 's' : ''}`)
          if (field.max !== undefined) s = s.max(field.max, `Max ${field.max} characters`)
          if (field.pattern) {
            try { s = s.regex(new RegExp(field.pattern), `Must match pattern: ${field.pattern}`) } catch { /* invalid regex */ }
          }
          schema = s
        }
      }
    }

    shape[field.key] = field.required ? schema : schema.optional()
  }

  return z.object(shape)
}
