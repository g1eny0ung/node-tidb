import { describe, expect, it, vi } from 'vitest'
import type { Connection, Pool, PoolConnection } from 'mysql2/promise'
import {
  setTiDBSessionVariables,
  withReadEngine,
  withReplicaRead,
} from '../src/index.js'

function createMockConnection(prevValue = 'tikv,tiflash,tidb') {
  return {
    query: vi
      .fn()
      .mockResolvedValueOnce([[{ prev: prevValue }], []])
      .mockResolvedValue([[], []]),
  } as unknown as Connection & { query: ReturnType<typeof vi.fn> }
}

describe('withReadEngine', () => {
  it('sets tidb_isolation_read_engines and restores the previous value', async () => {
    const conn = createMockConnection('tikv,tiflash,tidb')

    const result = await withReadEngine(
      conn,
      ['tiflash', 'tidb'],
      async (tx) => {
        await tx.query('SELECT COUNT(*) FROM orders')
        return 123
      },
    )

    expect(result).toBe(123)
    expect(conn.query).toHaveBeenNthCalledWith(1, {
      sql: 'SELECT @@SESSION.tidb_isolation_read_engines AS prev',
      rowsAsArray: false,
      nestTables: false,
    })
    expect(conn.query).toHaveBeenNthCalledWith(
      2,
      'SET SESSION tidb_isolation_read_engines = ?',
      ['tiflash,tidb'],
    )
    expect(conn.query).toHaveBeenNthCalledWith(3, 'SELECT COUNT(*) FROM orders')
    expect(conn.query).toHaveBeenNthCalledWith(
      4,
      'SET SESSION tidb_isolation_read_engines = ?',
      ['tikv,tiflash,tidb'],
    )
  })

  it('restores the previous value even if callback throws', async () => {
    const conn = createMockConnection('tikv,tidb')

    await expect(
      withReadEngine(conn, 'tiflash', async () => {
        throw new Error('boom')
      }),
    ).rejects.toThrow('boom')

    expect(conn.query).toHaveBeenLastCalledWith(
      'SET SESSION tidb_isolation_read_engines = ?',
      ['tikv,tidb'],
    )
  })

  it('restores the previous value when query returns array or nested rows', async () => {
    const arrayConn = {
      query: vi
        .fn()
        .mockResolvedValueOnce([[['tikv,tidb']], []])
        .mockResolvedValue([[], []]),
    } as unknown as Connection & { query: ReturnType<typeof vi.fn> }

    await withReadEngine(arrayConn, 'tiflash', async () => 'ok')

    expect(arrayConn.query).toHaveBeenLastCalledWith(
      'SET SESSION tidb_isolation_read_engines = ?',
      ['tikv,tidb'],
    )

    const nestedConn = {
      query: vi
        .fn()
        .mockResolvedValueOnce([[{ '': { prev: 'tikv' } }], []])
        .mockResolvedValue([[], []]),
    } as unknown as Connection & { query: ReturnType<typeof vi.fn> }

    await withReadEngine(nestedConn, 'tiflash', async () => 'ok')

    expect(nestedConn.query).toHaveBeenLastCalledWith(
      'SET SESSION tidb_isolation_read_engines = ?',
      ['tikv'],
    )
  })

  it('throws before modifying session state if previous value cannot be read', async () => {
    const conn = {
      query: vi.fn().mockResolvedValueOnce([[], []]),
    } as unknown as Connection & { query: ReturnType<typeof vi.fn> }

    await expect(
      withReadEngine(conn, 'tiflash', async () => 'ok'),
    ).rejects.toThrow('Failed to read previous value')

    expect(conn.query).toHaveBeenCalledTimes(1)
  })

  it('destroys pooled connection and throws when restoring session variable fails', async () => {
    const release = vi.fn()
    const destroy = vi.fn()
    const restoreErr = new Error('restore failed')
    const poolConn = {
      query: vi
        .fn()
        .mockResolvedValueOnce([[{ prev: 'tikv,tiflash,tidb' }], []])
        .mockResolvedValueOnce([[], []])
        .mockRejectedValueOnce(restoreErr),
      release,
      destroy,
    } as unknown as PoolConnection
    const pool = {
      getConnection: vi.fn().mockResolvedValue(poolConn),
    } as unknown as Pool

    await expect(
      withReadEngine(pool, 'tiflash', async () => 'ok'),
    ).rejects.toThrow('restore failed')

    expect(destroy).toHaveBeenCalledTimes(1)
    expect(release).not.toHaveBeenCalled()
  })

  it('destroys pooled connection and preserves callback error when both callback and restore fail', async () => {
    const release = vi.fn()
    const destroy = vi.fn()
    const poolConn = {
      query: vi
        .fn()
        .mockResolvedValueOnce([[{ prev: 'leader' }], []])
        .mockResolvedValueOnce([[], []])
        .mockRejectedValueOnce(new Error('restore failed')),
      release,
      destroy,
    } as unknown as PoolConnection
    const pool = {
      getConnection: vi.fn().mockResolvedValue(poolConn),
    } as unknown as Pool

    await expect(
      withReplicaRead(pool, 'closest-replicas', async () => {
        throw new Error('query boom')
      }),
    ).rejects.toThrow('query boom')

    expect(destroy).toHaveBeenCalledTimes(1)
    expect(release).not.toHaveBeenCalled()
  })

  it('validates read engines', async () => {
    const conn = createMockConnection()

    await expect(withReadEngine(conn, [], async () => {})).rejects.toThrow(
      RangeError,
    )
    await expect(
      withReadEngine(conn, 'invalid' as never, async () => {}),
    ).rejects.toThrow(RangeError)
  })
})

describe('withReplicaRead', () => {
  it('sets tidb_replica_read and restores previous value on a Pool', async () => {
    const release = vi.fn()
    const poolConn = Object.assign(createMockConnection('leader'), {
      release,
    }) as unknown as PoolConnection
    const pool = {
      getConnection: vi.fn().mockResolvedValue(poolConn),
    } as unknown as Pool

    const result = await withReplicaRead(pool, 'closest-replicas', async () => {
      return 'ok'
    })

    expect(result).toBe('ok')
    expect(poolConn.query).toHaveBeenNthCalledWith(
      2,
      'SET SESSION tidb_replica_read = ?',
      ['closest-replicas'],
    )
    expect(poolConn.query).toHaveBeenNthCalledWith(
      3,
      'SET SESSION tidb_replica_read = ?',
      ['leader'],
    )
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('rejects invalid replica read mode', async () => {
    const conn = createMockConnection()
    await expect(
      withReplicaRead(conn, 'bad-mode' as never, async () => {}),
    ).rejects.toThrow(RangeError)
  })
})

describe('setTiDBSessionVariables', () => {
  it('sets multiple typed TiDB session variables in one parameterized statement', async () => {
    const conn = {
      query: vi.fn().mockResolvedValue([[], []]),
    } as unknown as Connection & { query: ReturnType<typeof vi.fn> }

    await setTiDBSessionVariables(conn, {
      tidb_txn_mode: 'optimistic',
      tidb_isolation_read_engines: ['tikv', 'tidb'],
      tidb_mem_quota_query: 1073741824,
      max_execution_time: 5000,
    })

    expect(conn.query).toHaveBeenCalledWith(
      'SET SESSION tidb_txn_mode = ?, SESSION tidb_isolation_read_engines = ?, SESSION tidb_mem_quota_query = ?, SESSION max_execution_time = ?',
      ['optimistic', 'tikv,tidb', 1073741824, 5000],
    )
  })

  it('does nothing when no variables are provided and rejects unknown variables', async () => {
    const conn = {
      query: vi.fn().mockResolvedValue([[], []]),
    } as unknown as Connection & { query: ReturnType<typeof vi.fn> }

    await setTiDBSessionVariables(conn, {})
    expect(conn.query).not.toHaveBeenCalled()

    await expect(
      setTiDBSessionVariables(conn, { unknown_var: 1 } as never),
    ).rejects.toThrow(RangeError)
  })

  it('rejects a Pool at both compile-time and runtime', async () => {
    const pool = {
      getConnection: vi.fn(),
      query: vi.fn(),
    } as unknown as Pool

    await expect(
      // @ts-expect-error setTiDBSessionVariables requires a single Connection, not a Pool
      setTiDBSessionVariables(pool, { tidb_txn_mode: 'optimistic' }),
    ).rejects.toThrow(TypeError)

    await expect(
      // @ts-expect-error setTiDBSessionVariables requires a single Connection, not a Pool
      setTiDBSessionVariables(pool, {}),
    ).rejects.toThrow(TypeError)

    expect(pool.query).not.toHaveBeenCalled()
  })
})
