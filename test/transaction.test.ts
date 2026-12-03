import { describe, expect, it, vi } from 'vitest'
import type { Connection, Pool, PoolConnection } from 'mysql2/promise'
import {
  TIDB_RETRYABLE_ERROR_CODES,
  isRetryableTiDBError,
  withStaleRead,
  withTransaction,
} from '../src/index.js'

function createMockConnection() {
  return {
    query: vi.fn().mockResolvedValue([[], []]),
    commit: vi.fn().mockResolvedValue(undefined),
    rollback: vi.fn().mockResolvedValue(undefined),
  } as unknown as Connection & {
    query: ReturnType<typeof vi.fn>
    commit: ReturnType<typeof vi.fn>
    rollback: ReturnType<typeof vi.fn>
  }
}

describe('isRetryableTiDBError', () => {
  it('recognizes retryable TiDB/MySQL error numbers including 8002', () => {
    expect(TIDB_RETRYABLE_ERROR_CODES.has(8002)).toBe(true)
    for (const errno of TIDB_RETRYABLE_ERROR_CODES) {
      expect(isRetryableTiDBError({ errno })).toBe(true)
    }
  })

  it('recognizes retryable error codes', () => {
    expect(isRetryableTiDBError({ code: 'ER_LOCK_DEADLOCK' })).toBe(true)
    expect(isRetryableTiDBError({ code: 'ER_LOCK_WAIT_TIMEOUT' })).toBe(true)
  })

  it('returns false for non-retryable or non-object errors', () => {
    expect(isRetryableTiDBError({ errno: 1062, code: 'ER_DUP_ENTRY' })).toBe(
      false,
    )
    expect(isRetryableTiDBError(new Error('generic'))).toBe(false)
    expect(isRetryableTiDBError(null)).toBe(false)
    expect(isRetryableTiDBError('string error')).toBe(false)
  })
})

describe('withTransaction', () => {
  it('runs BEGIN, callback, and COMMIT on a connection', async () => {
    const conn = createMockConnection()

    const result = await withTransaction(conn, async (tx) => {
      await tx.query('SELECT 1')
      return 'ok'
    })

    expect(result).toBe('ok')
    expect(conn.query).toHaveBeenNthCalledWith(1, 'BEGIN')
    expect(conn.query).toHaveBeenNthCalledWith(2, 'SELECT 1')
    expect(conn.commit).toHaveBeenCalledTimes(1)
    expect(conn.rollback).not.toHaveBeenCalled()
  })

  it('supports optimistic and pessimistic modes', async () => {
    const conn = createMockConnection()

    await withTransaction(conn, async () => {}, { mode: 'optimistic' })
    expect(conn.query).toHaveBeenCalledWith('BEGIN OPTIMISTIC')

    await withTransaction(conn, async () => {}, { mode: 'pessimistic' })
    expect(conn.query).toHaveBeenCalledWith('BEGIN PESSIMISTIC')
  })

  it('retries on retryable TiDB errors and succeeds when a later attempt passes', async () => {
    const conn = createMockConnection()
    const onRetry = vi.fn()
    let calls = 0

    const result = await withTransaction(
      conn,
      async () => {
        calls++
        if (calls < 3) {
          throw Object.assign(new Error('Write conflict'), { errno: 9007 })
        }
        return 'recovered'
      },
      { retries: 3, baseDelayMs: 0, onRetry },
    )

    expect(result).toBe('recovered')
    expect(calls).toBe(3)
    expect(conn.rollback).toHaveBeenCalledTimes(2)
    expect(conn.commit).toHaveBeenCalledTimes(1)
    expect(onRetry).toHaveBeenCalledTimes(2)
  })

  it('does not retry non-retryable errors and rethrows after rollback', async () => {
    const conn = createMockConnection()
    const dupErr = Object.assign(new Error('Duplicate entry'), { errno: 1062 })

    await expect(
      withTransaction(
        conn,
        async () => {
          throw dupErr
        },
        { retries: 3, baseDelayMs: 0 },
      ),
    ).rejects.toThrow('Duplicate entry')

    expect(conn.rollback).toHaveBeenCalledTimes(1)
    expect(conn.commit).not.toHaveBeenCalled()
  })

  it('rethrows after exhausting retries', async () => {
    const conn = createMockConnection()
    const conflictErr = Object.assign(new Error('Schema changed'), {
      errno: 8028,
    })

    await expect(
      withTransaction(
        conn,
        async () => {
          throw conflictErr
        },
        { retries: 2, baseDelayMs: 0 },
      ),
    ).rejects.toThrow('Schema changed')

    expect(conn.query).toHaveBeenCalledTimes(3)
    expect(conn.rollback).toHaveBeenCalledTimes(3)
  })

  it('acquires and releases a connection when given a Pool', async () => {
    const release = vi.fn()
    const poolConn = Object.assign(createMockConnection(), {
      release,
    }) as unknown as PoolConnection
    const pool = {
      getConnection: vi.fn().mockResolvedValue(poolConn),
    } as unknown as Pool

    const value = await withTransaction(pool, async () => 42)

    expect(value).toBe(42)
    expect(pool.getConnection).toHaveBeenCalledTimes(1)
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('destroys pooled connection and stops retrying when rollback fails', async () => {
    const release = vi.fn()
    const destroy = vi.fn()
    const baseConn = createMockConnection()
    baseConn.rollback.mockRejectedValueOnce(new Error('rollback failed'))
    const poolConn = Object.assign(baseConn, {
      release,
      destroy,
    }) as unknown as PoolConnection
    const pool = {
      getConnection: vi.fn().mockResolvedValue(poolConn),
    } as unknown as Pool

    await expect(
      withTransaction(
        pool,
        async () => {
          throw Object.assign(new Error('Write conflict'), { errno: 9007 })
        },
        { retries: 3, baseDelayMs: 0 },
      ),
    ).rejects.toThrow('Write conflict')

    expect(baseConn.query).toHaveBeenCalledTimes(1)
    expect(destroy).toHaveBeenCalledTimes(1)
    expect(release).not.toHaveBeenCalled()
  })

  it('rejects when connection still has SERVER_STATUS_IN_TRANS after DO 0 refresh without issuing BEGIN', async () => {
    const conn = Object.assign(createMockConnection(), {
      connection: { serverStatus: 0x0001 },
    }) as unknown as Connection & {
      query: ReturnType<typeof vi.fn>
      commit: ReturnType<typeof vi.fn>
      rollback: ReturnType<typeof vi.fn>
    }

    await expect(withTransaction(conn, async () => 'nope')).rejects.toThrow(
      /already has an active transaction/,
    )

    expect(conn.query).toHaveBeenCalledTimes(1)
    expect(conn.query).toHaveBeenCalledWith('DO 0')
    expect(conn.commit).not.toHaveBeenCalled()
    expect(conn.rollback).not.toHaveBeenCalled()
  })

  it('allows withTransaction when stale SERVER_STATUS_IN_TRANS is cleared by DO 0 refresh', async () => {
    const inner = { serverStatus: 0x0001 }
    const conn = Object.assign(createMockConnection(), {
      connection: inner,
    }) as unknown as Connection & {
      query: ReturnType<typeof vi.fn>
      commit: ReturnType<typeof vi.fn>
      rollback: ReturnType<typeof vi.fn>
    }
    conn.query.mockImplementation(async (sql: string) => {
      if (sql === 'DO 0') {
        inner.serverStatus = 0
      }
      return [[], []]
    })

    const result = await withTransaction(conn, async () => 'recovered')

    expect(result).toBe('recovered')
    expect(conn.query).toHaveBeenNthCalledWith(1, 'DO 0')
    expect(conn.query).toHaveBeenNthCalledWith(2, 'BEGIN')
    expect(conn.commit).toHaveBeenCalledTimes(1)
  })

  it('rejects nested withTransaction and withStaleRead on the same connection', async () => {
    const conn = createMockConnection()

    await withTransaction(conn, async (tx) => {
      await expect(withTransaction(tx, async () => 'inner')).rejects.toThrow(
        /already has an active transaction/,
      )
      await expect(
        withStaleRead(tx, { staleness: '5s' }, async () => 'stale'),
      ).rejects.toThrow(/already has an active transaction/)
    })

    expect(conn.query).toHaveBeenCalledTimes(1)
    expect(conn.query).toHaveBeenCalledWith('BEGIN')
    expect(conn.commit).toHaveBeenCalledTimes(1)
  })

  it('rejects concurrent withTransaction calls started synchronously on the same connection', async () => {
    const conn = createMockConnection()
    let secondRan = false

    const [first, second] = await Promise.allSettled([
      withTransaction(conn, async () => 'first-ok'),
      withTransaction(conn, async () => {
        secondRan = true
        return 'second-ok'
      }),
    ])

    expect(first.status).toBe('fulfilled')
    expect(second.status).toBe('rejected')
    expect(secondRan).toBe(false)
    expect(conn.query).toHaveBeenCalledTimes(1)
    expect(conn.commit).toHaveBeenCalledTimes(1)
  })
})
