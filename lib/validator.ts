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
// Constructs a Zod schema from dynamic field definitions stored in MongoDB.

export function buildRuntimeSchema(fields: DynamicFieldDef[]): z.ZodObject<z.ZodRawShape> {
  const shape: Record<string, z.ZodTypeAny> = {}

  for (const field of fields) {
    let schema: z.ZodTypeAny

    if (field.type === 'number') {
      let s = z.coerce.number()
      if (field.min !== undefined) s = s.min(field.min, `Min value is ${field.min}`)
      if (field.max !== undefined) s = s.max(field.max, `Max value is ${field.max}`)
      schema = s

    } else if (field.type === 'boolean') {
      schema = z.coerce.boolean()

    } else {
      // string
      const values = field.enumValues
        ? field.enumValues.split(',').map(v => v.trim()).filter(Boolean)
        : []

      if (values.length >= 2) {
        // enum validation takes priority over pattern/min/max
        schema = z.enum(values as [string, ...string[]])
      } else {
        let s = z.string()
        if (field.min !== undefined) s = s.min(field.min, `Min ${field.min} characters`)
        if (field.max !== undefined) s = s.max(field.max, `Max ${field.max} characters`)
        if (field.pattern) {
          try {
            s = s.regex(new RegExp(field.pattern), `Must match pattern: ${field.pattern}`)
          } catch {
            // invalid regex — skip silently
          }
        }
        schema = s
      }
    }

    shape[field.key] = field.required ? schema : schema.optional()
  }

  return z.object(shape)
}
