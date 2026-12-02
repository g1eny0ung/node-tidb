import type { TypeCast } from 'mysql2'

export type VectorInput = readonly number[] | Float32Array

export type VectorDistanceMetric =
  | 'cosine'
  | 'l2'
  | 'l1'
  | 'negative_inner_product'

export interface VectorTypeCastOptions {
  /**
   * Output format for decoded TiDB `VECTOR` columns.
   * @default 'array'
   */
  format?: 'array' | 'float32'
  /**
   * Optional explicit column names to decode as vectors in addition to native/auto-detected `VECTOR` columns.
   */
  columns?: readonly string[]
  /**
   * Automatically detect TiDB 8.5+ `VECTOR` columns on the wire.
   * TiDB serializes `VECTOR` columns as non-binary `LONG_BLOB` strings (while regular `TEXT`/`BLOB`
   * columns are serialized as `BLOB`). When enabled, non-binary `LONG_BLOB` values matching vector
   * syntax (`"[0.1,0.2,...]"`) are decoded, and any non-vector values are safely returned unchanged.
   * @default true
   */
  autoDetect?: boolean
}

const DISTANCE_FUNCTIONS: Record<VectorDistanceMetric, string> = {
  cosine: 'VEC_COSINE_DISTANCE',
  l2: 'VEC_L2_DISTANCE',
  l1: 'VEC_L1_DISTANCE',
  negative_inner_product: 'VEC_NEGATIVE_INNER_PRODUCT',
}

/**
 * Formats a JS numeric array or `Float32Array` into a TiDB `VECTOR` literal string (e.g. `"[0.1,0.2,0.3]"`).
 */
export function formatVector(vector: VectorInput): string {
  const parts: string[] = new Array(vector.length)
  for (let i = 0; i < vector.length; i++) {
    const val = vector[i]!
    if (!Number.isFinite(val)) {
      throw new RangeError(
        `Vector element at index ${i} must be a finite number, received: ${val}`,
      )
    }
    parts[i] = String(val)
  }
  return `[${parts.join(',')}]`
}

function tryParseVectorText(rawText: string): number[] | null {
  const text = rawText.trim()
  if (!text.startsWith('[') || !text.endsWith(']')) {
    return null
  }

  const inner = text.slice(1, -1).trim()
  if (inner.length === 0) {
    return []
  }

  const parts = inner.split(',')
  const values: number[] = new Array(parts.length)
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!.trim()
    if (part.length === 0) {
      return null
    }
    const num = Number(part)
    if (!Number.isFinite(num)) {
      return null
    }
    values[i] = num
  }

  return values
}

/**
 * Parses a TiDB `VECTOR` string/Buffer value (e.g. `"[0.1,0.2,0.3]"`) into a `number[]`.
 */
export function parseVector(raw: string | Buffer | null): number[] | null {
  if (raw === null) {
    return null
  }

  const text = (typeof raw === 'string' ? raw : raw.toString('utf8')).trim()
  if (!text.startsWith('[') || !text.endsWith(']')) {
    throw new SyntaxError(`Invalid TiDB vector value: "${text}"`)
  }

  const inner = text.slice(1, -1).trim()
  if (inner.length === 0) {
    return []
  }

  const values = inner.split(',').map((part) => {
    const trimmed = part.trim()
    const num = trimmed.length === 0 ? Number.NaN : Number(trimmed)
    if (!Number.isFinite(num)) {
      throw new SyntaxError(`Invalid numeric element "${part}" in TiDB vector`)
    }
    return num
  })

  return values
}

/**
 * Parses a TiDB `VECTOR` string/Buffer value into a `Float32Array`.
 */
export function parseVectorFloat32(
  raw: string | Buffer | null,
): Float32Array | null {
  const values = parseVector(raw)
  return values === null ? null : Float32Array.from(values)
}

/**
 * Returns the TiDB SQL vector distance function name for the given metric.
 */
export function vectorDistanceFunction(metric: VectorDistanceMetric): string {
  const fn = DISTANCE_FUNCTIONS[metric]
  if (!fn) {
    throw new RangeError(`Unsupported vector distance metric: "${String(metric)}"`)
  }
  return fn
}

/**
 * Creates a `mysql2` `typeCast` function that automatically decodes TiDB `VECTOR` columns
 * into `number[]` or `Float32Array`.
 */
export function createVectorTypeCast(
  options: VectorTypeCastOptions = {},
): TypeCast {
  const format = options.format ?? 'array'
  const columnSet = options.columns ? new Set(options.columns) : null
  const autoDetect = options.autoDetect ?? true

  return (field, next) => {
    const fieldType = String(field.type)
    const isVectorType = fieldType === 'VECTOR'
    const isListedColumn = columnSet ? columnSet.has(field.name) : false

    if (isVectorType || isListedColumn) {
      const raw = field.string()
      if (raw === null) {
        return null
      }
      return format === 'float32' ? parseVectorFloat32(raw) : parseVector(raw)
    }

    if (autoDetect && fieldType === 'LONG_BLOB') {
      const value = next()
      if (typeof value !== 'string') {
        return value
      }
      const parsed = tryParseVectorText(value)
      if (parsed === null) {
        return value
      }
      return format === 'float32' ? Float32Array.from(parsed) : parsed
    }

    return next()
  }
}
