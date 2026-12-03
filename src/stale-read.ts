import mysql from 'mysql2/promise'
import type { Connection, Pool, PoolConnection } from 'mysql2/promise'
import {
  assertNotInTransaction,
  markTransactionActive,
  unmarkTransactionActive,
} from './transaction-state.js'

export type StaleReadOptions =
  | {
      /**
       * Relative staleness duration, e.g. `'5s'`, `'500ms'`, `'2m'`, `'1h'`, or a positive number of seconds.
       */
      staleness: string | number
      asOf?: never
    }
  | {
      /**
       * Exact historical timestamp (`Date` formatted as UTC RFC3339, or a TiDB timestamp string).
       */
      asOf: Date | string
      staleness?: never
    }

const DURATION_PATTERN =
  /^(\d+)\s*(ms|s|sec|secs|second|seconds|m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days)$/i

/**
 * Formats a `StaleReadOptions` object into a safe TiDB `AS OF TIMESTAMP` expression.
 */
export function formatStaleReadTimestamp(options: StaleReadOptions): string {
  if (options.staleness !== undefined) {
    if (typeof options.staleness === 'number') {
      if (!Number.isFinite(options.staleness) || options.staleness <= 0) {
        throw new RangeError(
          `Stale read staleness must be a positive number of seconds, received: ${options.staleness}`,
        )
      }
      if (Number.isInteger(options.staleness)) {
        return `NOW(6) - INTERVAL ${options.staleness} SECOND`
      }
      const microseconds = Math.round(options.staleness * 1_000_000)
      if (microseconds <= 0) {
        throw new RangeError(
          `Stale read staleness must be at least 1 microsecond, received: ${options.staleness}`,
        )
      }
      return `NOW(6) - INTERVAL ${microseconds} MICROSECOND`
    }

    const match = options.staleness.trim().match(DURATION_PATTERN)
    if (!match) {
      throw new RangeError(
        `Invalid stale read duration "${options.staleness}". Expected formats like "5s", "500ms", "2m", "1h", or "1d".`,
      )
    }

    const amount = Number(match[1])
    if (amount <= 0) {
      throw new RangeError(
        `Stale read duration must be greater than 0, received: "${options.staleness}"`,
      )
    }

    const rawUnit = match[2]!.toLowerCase()
    if (rawUnit === 'ms') {
      return `NOW(6) - INTERVAL ${amount * 1000} MICROSECOND`
    }
    if (rawUnit.startsWith('s')) {
      return `NOW(6) - INTERVAL ${amount} SECOND`
    }
    if (rawUnit.startsWith('m')) {
      return `NOW(6) - INTERVAL ${amount} MINUTE`
    }
    if (rawUnit.startsWith('h')) {
      return `NOW(6) - INTERVAL ${amount} HOUR`
    }
    return `NOW(6) - INTERVAL ${amount} DAY`
  }

  if (options.asOf instanceof Date) {
    if (Number.isNaN(options.asOf.getTime())) {
      throw new RangeError('Invalid Date provided for stale read `asOf`')
    }
    return mysql.escape(options.asOf.toISOString())
  }

  if (typeof options.asOf === 'string' && options.asOf.trim().length > 0) {
    return mysql.escape(options.asOf.trim())
  }

  throw new RangeError(
    'Stale read requires either a valid `staleness` duration or `asOf` timestamp',
  )
}

function isPool(target: Connection | Pool): target is Pool {
  return (
    'getConnection' in target && typeof target.getConnection === 'function'
  )
}

/**
 * Executes a callback inside a TiDB read-only Stale Read transaction
 * (`START TRANSACTION READ ONLY AS OF TIMESTAMP ...`).
 *
 * Accepts either a `Connection` or a `Pool`. When a `Pool` is passed, a connection is
 * acquired for the duration of the stale read and automatically released afterward.
 */
export async function withStaleRead<T>(
  connOrPool: Connection | Pool,
  options: StaleReadOptions,
  fn: (connection: Connection) => Promise<T>,
): Promise<T> {
  const timestampExpr = formatStaleReadTimestamp(options)
  const poolConn: PoolConnection | null = isPool(connOrPool)
    ? await connOrPool.getConnection()
    : null
  const conn: Connection = poolConn ?? (connOrPool as Connection)
  let shouldDestroyPoolConn = false
  let markedActive = false

  try {
    await assertNotInTransaction(conn, 'withStaleRead')
    markTransactionActive(conn)
    markedActive = true

    await conn.query(
      `START TRANSACTION READ ONLY AS OF TIMESTAMP ${timestampExpr}`,
    )
    try {
      const result = await fn(conn)
      await conn.commit()
      return result
    } catch (error) {
      try {
        await conn.rollback()
      } catch {
        shouldDestroyPoolConn = true
      }
      throw error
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
