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

export interface BatchDmlExecuteOptions extends BatchDmlOptions {
  dryRun?: false
}

export interface BatchDmlDryRunOptions extends BatchDmlOptions {
  dryRun: true | 'query'
}

export interface BatchDmlResult {
  numberOfJobs: number
  jobStatus: string
  rows: RowDataPacket[]
}

export interface BatchDmlDryRunResult {
  dryRun: true | 'query'
  numberOfJobs: null
  jobStatus: 'dry run'
  statements: string[]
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

function getRowRecord(row: unknown): Record<string, unknown> | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) {
    return null
  }
  const record = row as Record<string, unknown>
  const values = Object.values(record)
  if (
    values.length === 1 &&
    values[0] &&
    typeof values[0] === 'object' &&
    !Array.isArray(values[0])
  ) {
    return values[0] as Record<string, unknown>
  }
  return record
}

function findColumnCaseInsensitive(
  row: unknown,
  columnLower: string,
  arrayIndex: number,
): unknown {
  if (row == null) {
    return undefined
  }
  if (Array.isArray(row)) {
    return row[arrayIndex]
  }
  const record = getRowRecord(row)
  if (!record) {
    return undefined
  }
  for (const [key, value] of Object.entries(record)) {
    if (key.toLowerCase() === columnLower) {
      return value
    }
  }
  return undefined
}

function extractDryRunStatements(
  rows: readonly RowDataPacket[],
  dryRun: true | 'query',
): string[] {
  const preferredColumn =
    dryRun === 'query' ? 'query statement' : 'split statement examples'

  const statements: string[] = []
  for (const row of rows) {
    let val = findColumnCaseInsensitive(row, preferredColumn, 0)
    if (val === undefined) {
      const record = getRowRecord(row)
      if (record) {
        val = Object.values(record)[0]
      }
    }
    if (val !== undefined && val !== null) {
      statements.push(String(val))
    }
  }
  return statements
}

/**
 * Executes a TiDB non-transactional `BATCH` DML statement to avoid hitting single-transaction
 * size limits (`txn-total-size-limit`) on large `DELETE` / `UPDATE` / `INSERT` workloads.
 */
export async function batchDml(
  connOrPool: Connection | Pool,
  dml: string,
  options: BatchDmlDryRunOptions,
): Promise<BatchDmlDryRunResult>
export async function batchDml(
  connOrPool: Connection | Pool,
  dml: string,
  params: readonly unknown[],
  options: BatchDmlDryRunOptions,
): Promise<BatchDmlDryRunResult>
export async function batchDml(
  connOrPool: Connection | Pool,
  dml: string,
  options: BatchDmlExecuteOptions,
): Promise<BatchDmlResult>
export async function batchDml(
  connOrPool: Connection | Pool,
  dml: string,
  params: readonly unknown[],
  options: BatchDmlExecuteOptions,
): Promise<BatchDmlResult>
export async function batchDml(
  connOrPool: Connection | Pool,
  dml: string,
  options: BatchDmlOptions,
): Promise<BatchDmlResult | BatchDmlDryRunResult>
export async function batchDml(
  connOrPool: Connection | Pool,
  dml: string,
  params: readonly unknown[],
  options: BatchDmlOptions,
): Promise<BatchDmlResult | BatchDmlDryRunResult>
export async function batchDml(
  connOrPool: Connection | Pool,
  dml: string,
  paramsOrOptions: readonly unknown[] | BatchDmlOptions,
  maybeOptions?: BatchDmlOptions,
): Promise<BatchDmlResult | BatchDmlDryRunResult> {
  const hasParams = Array.isArray(paramsOrOptions)
  const params = hasParams ? [...paramsOrOptions] : undefined
  const options = hasParams ? maybeOptions! : (paramsOrOptions as BatchDmlOptions)

  const sql = buildBatchDmlSql(dml, options)
  const queryOptions = {
    sql,
    rowsAsArray: false,
    nestTables: false,
  }
  const [rows] = params
    ? await connOrPool.query<RowDataPacket[]>(queryOptions, params)
    : await connOrPool.query<RowDataPacket[]>(queryOptions)

  if (options.dryRun === true || options.dryRun === 'query') {
    return {
      dryRun: options.dryRun,
      numberOfJobs: null,
      jobStatus: 'dry run',
      statements: extractDryRunStatements(rows, options.dryRun),
      rows,
    }
  }

  const summary = rows[0]
  const rawNumberOfJobs = findColumnCaseInsensitive(
    summary,
    'number of jobs',
    0,
  )
  const rawJobStatus = findColumnCaseInsensitive(summary, 'job status', 1)

  const numberOfJobs =
    rawNumberOfJobs !== undefined && rawNumberOfJobs !== null
      ? Number(rawNumberOfJobs)
      : 0
  const jobStatus =
    rawJobStatus !== undefined && rawJobStatus !== null
      ? String(rawJobStatus)
      : 'all succeeded'

  return {
    numberOfJobs,
    jobStatus,
    rows,
  }
}
