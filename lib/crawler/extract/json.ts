// Pure JSON extractor: turns an API response into flat rows.

export const JSON_LIMITS = { rows: 20_000, columns: 200, depth: 6, cellChars: 5000 }

/** Pick the row array: the top-level array, or the first (largest) array property of an object. */
export function pickRows(data: unknown): unknown[] {
  if (Array.isArray(data)) return data
  if (data && typeof data === 'object') {
    let best: unknown[] | null = null
    const visit = (obj: Record<string, unknown>, depth: number) => {
      for (const v of Object.values(obj)) {
        if (Array.isArray(v) && (!best || v.length > best.length)) best = v
        else if (v && typeof v === 'object' && depth < 2) visit(v as Record<string, unknown>, depth + 1)
      }
    }
    visit(data as Record<string, unknown>, 0)
    return best ?? [data]
  }
  return [{ value: data }]
}

/** Flatten nested objects to dot keys; arrays of primitives are joined, arrays of objects JSON-encoded. */
export function flattenObject(value: unknown, prefix = '', out: Record<string, string | number | boolean | null> = {}, depth = 0): Record<string, string | number | boolean | null> {
  if (value === null || value === undefined) {
    if (prefix) out[prefix] = null
    return out
  }
  if (typeof value !== 'object') {
    out[prefix || 'value'] = typeof value === 'string' ? value.slice(0, JSON_LIMITS.cellChars) : (value as number | boolean)
    return out
  }
  if (Array.isArray(value)) {
    const primitives = value.every(v => v === null || typeof v !== 'object')
    out[prefix || 'value'] = (primitives ? value.join(', ') : JSON.stringify(value)).slice(0, JSON_LIMITS.cellChars)
    return out
  }
  if (depth >= JSON_LIMITS.depth) {
    out[prefix || 'value'] = JSON.stringify(value).slice(0, JSON_LIMITS.cellChars)
    return out
  }
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (Object.keys(out).length >= JSON_LIMITS.columns) break
    flattenObject(v, prefix ? `${prefix}.${k}` : k, out, depth + 1)
  }
  return out
}

export function extractJsonRows(data: unknown): Record<string, string | number | boolean | null>[] {
  return pickRows(data).slice(0, JSON_LIMITS.rows).map(r => flattenObject(r))
}
