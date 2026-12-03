import type { Connection, Pool, PoolConnection } from 'mysql2/promise'
import {
  assertNotInTransaction,
  markTransactionActive,
  unmarkTransactionActive,
} from './transaction-state.js'

export type TiDBTransactionMode = 'optimistic' | 'pessimistic'

/**
 * TiDB & MySQL error numbers that are safe to retry by re-running the transaction.
 * - 1205: Lock wait timeout exceeded
 * - 1213: Deadlock found when trying to get lock
 * - 8002: Cannot retry SELECT FOR UPDATE statement (TiDB)
 * - 8005: Write conflict (TiDB)
 * - 8022: Transaction commit failed (TiDB)
 * - 8028: Information schema is changed (TiDB)
 * - 9007: Write conflict (TiDB)
 */
export const TIDB_RETRYABLE_ERROR_CODES: ReadonlySet<number> = new Set([
  1205, 1213, 8002, 8005, 8022, 8028, 9007,
])

const RETRYABLE_ERROR_NAMES: ReadonlySet<string> = new Set([
  'ER_LOCK_WAIT_TIMEOUT',
  'ER_LOCK_DEADLOCK',
])

export interface TransactionOptions {
  /**
   * TiDB transaction mode (`BEGIN OPTIMISTIC` or `BEGIN PESSIMISTIC`).
   * Omit to use the server/session default (`BEGIN`).
   */
  mode?: TiDBTransactionMode
  /**
   * Maximum number of retries after the initial attempt fails with a retryable error.
   * @default 3
   */
  retries?: number
  /**
   * Base backoff delay in milliseconds before the first retry.
   * @default 50
   */
  baseDelayMs?: number
  /**
   * Maximum backoff delay in milliseconds.
   * @default 2000
   */
  maxDelayMs?: number
  /**
   * Custom predicate to decide whether an error should trigger a retry.
   * @default isRetryableTiDBError
   */
  shouldRetry?: (error: unknown, attempt: number) => boolean
  /**
   * Optional hook invoked right before sleeping for a retry.
   */
  onRetry?: (error: unknown, attempt: number, delayMs: number) => void
}

interface MaybeMySQLError {
  errno?: unknown
  code?: unknown
}

/**
 * Returns true if the given error is a known retryable TiDB/MySQL transaction error.
 */
export function isRetryableTiDBError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false
  }

  const { errno, code } = error as MaybeMySQLError

  if (typeof errno === 'number' && TIDB_RETRYABLE_ERROR_CODES.has(errno)) {
    return true
  }

  if (typeof code === 'string' && RETRYABLE_ERROR_NAMES.has(code)) {
    return true
  }

  return false
}

function isPool(target: Connection | Pool): target is Pool {
  return (
    'getConnection' in target && typeof target.getConnection === 'function'
  )
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) {
    return Promise.resolve()
  }
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getBeginStatement(mode?: TiDBTransactionMode): string {
  if (mode === 'optimistic') {
    return 'BEGIN OPTIMISTIC'
  }
  if (mode === 'pessimistic') {
    return 'BEGIN PESSIMISTIC'
  }
  return 'BEGIN'
}

/**
 * Executes a callback inside a TiDB transaction with automatic exponential-backoff retry
 * on retryable TiDB conflict / schema-change / deadlock errors.
 *
 * Accepts either a `Connection` or a `Pool`. When a `Pool` is passed, a connection is
 * acquired for the duration of the transaction and automatically released afterward.
 */
export async function withTransaction<T>(
  connOrPool: Connection | Pool,
  fn: (connection: Connection) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  const {
    mode,
    retries = 3,
    baseDelayMs = 50,
    maxDelayMs = 2000,
    shouldRetry = isRetryableTiDBError,
    onRetry,
  } = options

  const poolConn: PoolConnection | null = isPool(connOrPool)
    ? await connOrPool.getConnection()
    : null
  const conn: Connection = poolConn ?? (connOrPool as Connection)
  const beginSql = getBeginStatement(mode)
  let shouldDestroyPoolConn = false
  let markedActive = false

  try {
    await assertNotInTransaction(conn, 'withTransaction')
    markTransactionActive(conn)
    markedActive = true

    for (let attempt = 0; ; attempt++) {
      await conn.query(beginSql)
      try {
        const result = await fn(conn)
        await conn.commit()
        return result
      } catch (error) {
        let rollbackFailed = false
        try {
          await conn.rollback()
        } catch {
          rollbackFailed = true
          shouldDestroyPoolConn = true
        }

        if (
          !rollbackFailed &&
          attempt < retries &&
          shouldRetry(error, attempt + 1)
        ) {
          const expDelay = Math.min(maxDelayMs, baseDelayMs * 2 ** attempt)
          const jitter =
            expDelay > 0 ? Math.floor(Math.random() * Math.min(expDelay, 50)) : 0
          const delayMs = Math.min(maxDelayMs, expDelay + jitter)
          onRetry?.(error, attempt + 1, delayMs)
          await sleep(delayMs)
          continue
        }

        throw error
      }
    }
  } finally {
    if (markedActive) {
      unmarkTransactionActive(conn)
    }
    if (poolConn) {
      if (shouldDestroyPoolConn && typeof poolConn.destroy === 'function') {
        poolConn.destroy()
      } else {
        poolConn.release()
      }
    }
  }
}
