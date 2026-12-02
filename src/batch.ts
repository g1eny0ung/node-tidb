import mysql from 'mysql2/promise'
import type { Connection, Pool, RowDataPacket } from 'mysql2/promise'

export interface BatchDmlOptions {
  /**
   * Number of rows processed per non-transactional batch (`LIMIT <n>`).
   */
  limit: number
  /**
   * Optional sharding column name (`BATCH ON <col>`). Escaped as an identifier.
   */
  on?: string
  /**
   * When true, runs `DRY RUN` (or `'query'` for `DRY RUN QUERY`) without modifying data.
   */
  dryRun?: boolean | 'query'
}

export interface BatchDmlResult {
  numberOfJobs: number
  jobStatus: string
  rows: RowDataPacket[]
}

/**
 * Builds a TiDB non-transactional `BATCH` DML statement:
 * `BATCH [ON <col>] LIMIT <limit> [DRY RUN [QUERY]] <dml>`
 */
export function buildBatchDmlSql(
  dml: string,
  options: BatchDmlOptions,
): string {
  const { limit, on, dryRun } = options

  if (!Number.isInteger(limit) || limit <= 0) {
    throw new RangeError(
      `Batch DML limit must be a positive integer, received: ${limit}`,
    )
  }

  const trimmedDml = dml.trim()
  if (!/^(DELETE|UPDATE|INSERT)\b/i.test(trimmedDml)) {
    throw new RangeError(
      'Batch DML statement must start with DELETE, UPDATE, or INSERT',
    )
  }

  const parts = ['BATCH']
  if (on !== undefined) {
    if (on.trim().length === 0) {
      throw new RangeError('Batch DML `on` column name cannot be empty')
    }
    parts.push(`ON ${mysql.escapeId(on.trim())}`)
  }

  parts.push(`LIMIT ${limit}`)

  if (dryRun === 'query') {
    parts.push('DRY RUN QUERY')
  } else if (dryRun === true) {
    parts.push('DRY RUN')
  }

  parts.push(trimmedDml)
  return parts.join(' ')
}

/**
 * Executes a TiDB non-transactional `BATCH` DML statement to avoid hitting single-transaction
 * size limits (`txn-total-size-limit`) on large `DELETE` / `UPDATE` / `INSERT` workloads.
 */
export async function batchDml(
  connOrPool: Connection | Pool,
  dml: string,
  options: BatchDmlOptions,
): Promise<BatchDmlResult>
export async function batchDml(
  connOrPool: Connection | Pool,
  dml: string,
  params: readonly unknown[],
  options: BatchDmlOptions,
): Promise<BatchDmlResult>
export async function batchDml(
  connOrPool: Connection | Pool,
  dml: string,
  paramsOrOptions: readonly unknown[] | BatchDmlOptions,
  maybeOptions?: BatchDmlOptions,
): Promise<BatchDmlResult> {
  const hasParams = Array.isArray(paramsOrOptions)
  const params = hasParams ? [...paramsOrOptions] : undefined
  const options = hasParams ? maybeOptions! : (paramsOrOptions as BatchDmlOptions)

  const sql = buildBatchDmlSql(dml, options)
  const [rows] = params
    ? await connOrPool.query<RowDataPacket[]>(sql, params)
    : await connOrPool.query<RowDataPacket[]>(sql)

  const summary = rows[0] ?? {}
  const numberOfJobs = Number(
    summary['NUMBER OF JOBS'] ?? summary['number of jobs'] ?? rows.length,
  )
  const jobStatus = String(
    summary['JOB STATUS'] ?? summary['job status'] ?? 'all succeeded',
  )

  return {
    numberOfJobs,
    jobStatus,
    rows,
  }
}
