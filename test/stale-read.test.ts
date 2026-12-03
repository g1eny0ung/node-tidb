import { describe, expect, it, vi } from 'vitest'
import type { Connection, Pool, PoolConnection } from 'mysql2/promise'
import { formatStaleReadTimestamp, withStaleRead } from '../src/index.js'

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

describe('formatStaleReadTimestamp', () => {
  it('formats relative string durations into TiDB NOW(6) INTERVAL expressions', () => {
    expect(formatStaleReadTimestamp({ staleness: '5s' })).toBe(
      'NOW(6) - INTERVAL 5 SECOND',
    )
    expect(formatStaleReadTimestamp({ staleness: '500ms' })).toBe(
      'NOW(6) - INTERVAL 500000 MICROSECOND',
    )
    expect(formatStaleReadTimestamp({ staleness: '2m' })).toBe(
      'NOW(6) - INTERVAL 2 MINUTE',
    )
    expect(formatStaleReadTimestamp({ staleness: '1h' })).toBe(
      'NOW(6) - INTERVAL 1 HOUR',
    )
    expect(formatStaleReadTimestamp({ staleness: '1d' })).toBe(
      'NOW(6) - INTERVAL 1 DAY',
    )
  })

  it('formats numeric staleness in seconds with NOW(6)', () => {
    expect(formatStaleReadTimestamp({ staleness: 10 })).toBe(
      'NOW(6) - INTERVAL 10 SECOND',
    )
    expect(formatStaleReadTimestamp({ staleness: 1.5 })).toBe(
      'NOW(6) - INTERVAL 1500000 MICROSECOND',
    )
  })

  it('formats Date and string asOf timestamps safely', () => {
    const date = new Date('2026-12-02T00:00:00.000Z')
    expect(formatStaleReadTimestamp({ asOf: date })).toBe(
      "'2026-12-02T00:00:00.000Z'",
    )
    expect(formatStaleReadTimestamp({ asOf: '2026-12-02 00:00:00' })).toBe(
      "'2026-12-02 00:00:00'",
    )
  })

  it('rejects invalid durations or dates', () => {
    expect(() => formatStaleReadTimestamp({ staleness: '0s' })).toThrow(
      RangeError,
    )
    expect(() => formatStaleReadTimestamp({ staleness: -5 })).toThrow(
      RangeError,
    )
    expect(() => formatStaleReadTimestamp({ staleness: 0.0000001 })).toThrow(
      RangeError,
    )
    expect(() =>
      formatStaleReadTimestamp({ staleness: '5s; DROP TABLE users' }),
    ).toThrow(RangeError)
    expect(() =>
      formatStaleReadTimestamp({ asOf: new Date('invalid') }),
    ).toThrow(RangeError)
  })
})

describe('withStaleRead', () => {
  it('starts a read-only stale transaction, runs callback, and commits', async () => {
    const conn = createMockConnection()

    const result = await withStaleRead(conn, { staleness: '5s' }, async (tx) => {
      await tx.query('SELECT 1')
      return 'stale-ok'
    })

    expect(result).toBe('stale-ok')
    expect(conn.query).toHaveBeenNthCalledWith(
      1,
      'START TRANSACTION READ ONLY AS OF TIMESTAMP NOW(6) - INTERVAL 5 SECOND',
    )
    expect(conn.query).toHaveBeenNthCalledWith(2, 'SELECT 1')
    expect(conn.commit).toHaveBeenCalledTimes(1)
    expect(conn.rollback).not.toHaveBeenCalled()
  })

  it('rolls back and rethrows when callback fails', async () => {
    const conn = createMockConnection()

    await expect(
      withStaleRead(conn, { staleness: 5 }, async () => {
        throw new Error('query failed')
      }),
    ).rejects.toThrow('query failed')

    expect(conn.rollback).toHaveBeenCalledTimes(1)
    expect(conn.commit).not.toHaveBeenCalled()
  })

  it('acquires and releases a connection when given a Pool', async () => {
    const release = vi.fn()
    const poolConn = Object.assign(createMockConnection(), {
      release,
    }) as unknown as PoolConnection
    const pool = {
      getConnection: vi.fn().mockResolvedValue(poolConn),
    } as unknown as Pool

    const value = await withStaleRead(pool, { staleness: '5s' }, async () => 7)

    expect(value).toBe(7)
    expect(pool.getConnection).toHaveBeenCalledTimes(1)
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('destroys pooled connection when rollback fails', async () => {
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
      withStaleRead(pool, { staleness: '500ms' }, async () => {
        throw new Error('stale query failed')
      }),
    ).rejects.toThrow('stale query failed')

    expect(destroy).toHaveBeenCalledTimes(1)
    expect(release).not.toHaveBeenCalled()
  })

  it('rejects when connection still has SERVER_STATUS_IN_TRANS after DO 0 refresh without starting a new transaction', async () => {
    const conn = Object.assign(createMockConnection(), {
      connection: { serverStatus: 0x0001 },
    }) as unknown as Connection & { query: ReturnType<typeof vi.fn> }

    await expect(
      withStaleRead(conn, { staleness: '5s' }, async () => 'nope'),
    ).rejects.toThrow(/already has an active transaction/)

    expect(conn.query).toHaveBeenCalledTimes(1)
    expect(conn.query).toHaveBeenCalledWith('DO 0')
  })

  it('allows withStaleRead when stale SERVER_STATUS_IN_TRANS is cleared by DO 0 refresh', async () => {
    const inner = { serverStatus: 0x0001 }
    const conn = Object.assign(createMockConnection(), {
      connection: inner,
    }) as unknown as Connection & {
      query: ReturnType<typeof vi.fn>
      commit: ReturnType<typeof vi.fn>
    }
    conn.query.mockImplementation(async (sql: string) => {
      if (sql === 'DO 0') {
        inner.serverStatus = 0
      }
      return [[], []]
    })

    const result = await withStaleRead(conn, { staleness: '5s' }, async () => 'ok')

    expect(result).toBe('ok')
    expect(conn.query).toHaveBeenNthCalledWith(1, 'DO 0')
    expect(conn.query).toHaveBeenNthCalledWith(
      2,
      'START TRANSACTION READ ONLY AS OF TIMESTAMP NOW(6) - INTERVAL 5 SECOND',
    )
    expect(conn.commit).toHaveBeenCalledTimes(1)
  })

  it('rejects nested withStaleRead on the same connection without clearing outer active state', async () => {
    const conn = createMockConnection()

    await withStaleRead(conn, { staleness: '5s' }, async (tx) => {
      await expect(
        withStaleRead(tx, { staleness: '1s' }, async () => 'inner'),
      ).rejects.toThrow(/already has an active transaction/)

      // Outer transaction is still marked active after inner rejection
      await expect(
        withStaleRead(tx, { staleness: '1s' }, async () => 'inner2'),
      ).rejects.toThrow(/already has an active transaction/)
    })

    expect(conn.query).toHaveBeenCalledTimes(1)
    expect(conn.commit).toHaveBeenCalledTimes(1)
  })

  it('rejects concurrent withStaleRead calls started synchronously on the same connection', async () => {
    const conn = createMockConnection()
    let secondRan = false

    const [first, second] = await Promise.allSettled([
      withStaleRead(conn, { staleness: '5s' }, async () => 'first-ok'),
      withStaleRead(conn, { staleness: '5s' }, async () => {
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
