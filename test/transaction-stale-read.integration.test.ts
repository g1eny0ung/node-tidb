import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createConnection,
  withStaleRead,
  withTransaction,
  type Connection,
  type RowDataPacket,
} from '../src/index.js'

const runIntegration = Boolean(
  process.env.CI || process.env.TIDB_TEST_HOST || process.env.RUN_INTEGRATION_TESTS,
)

describe.skipIf(!runIntegration)(
  'Transaction & Stale Read TiDB integration',
  () => {
  let connection: Connection

  beforeAll(async () => {
    connection = await createConnection({
      host: process.env.TIDB_TEST_HOST ?? '127.0.0.1',
      port: process.env.TIDB_TEST_PORT
        ? Number(process.env.TIDB_TEST_PORT)
        : undefined,
      user: process.env.TIDB_TEST_USER ?? 'root',
      password: process.env.TIDB_TEST_PASSWORD,
    })
    await connection.query('CREATE DATABASE IF NOT EXISTS tidb_driver_test')
    await connection.query('USE tidb_driver_test')
    await connection.query(`
      CREATE TABLE IF NOT EXISTS txn_items (
        id INT PRIMARY KEY,
        val VARCHAR(64) NOT NULL
      )
    `)
    await connection.query('TRUNCATE TABLE txn_items')
  })

  afterAll(async () => {
    if (connection) {
      await connection.query('DROP TABLE IF EXISTS txn_items').catch(() => {})
      await connection.end()
    }
  })

  it('commits optimistic and pessimistic transactions via withTransaction', async () => {
    await withTransaction(
      connection,
      async (tx) => {
        await tx.query('INSERT INTO txn_items (id, val) VALUES (?, ?)', [
          1,
          'optimistic',
        ])
      },
      { mode: 'optimistic' },
    )

    await withTransaction(
      connection,
      async (tx) => {
        await tx.query('INSERT INTO txn_items (id, val) VALUES (?, ?)', [
          2,
          'pessimistic',
        ])
      },
      { mode: 'pessimistic' },
    )

    const [rows] = await connection.query<RowDataPacket[]>(
      'SELECT id, val FROM txn_items ORDER BY id',
    )
    expect(rows).toEqual([
      { id: 1, val: 'optimistic' },
      { id: 2, val: 'pessimistic' },
    ])
  })

  it('executes a TiDB stale read transaction via withStaleRead', async () => {
    const result = await withStaleRead(
      connection,
      { staleness: '1s' },
      async (tx) => {
        const [rows] = await tx.query<RowDataPacket[]>('SELECT 1 AS ok')
        return rows[0]?.ok
      },
    )

    expect(result).toBe(1)
  })

  it('rejects withTransaction and withStaleRead inside an active transaction without implicitly committing outer writes', async () => {
    await connection.beginTransaction()
    await connection.query('INSERT INTO txn_items (id, val) VALUES (?, ?)', [
      99,
      'uncommitted',
    ])

    await expect(
      withTransaction(connection, async () => 'nested'),
    ).rejects.toThrow(/already has an active transaction/)

    await expect(
      withStaleRead(connection, { staleness: '1s' }, async () => 'stale'),
    ).rejects.toThrow(/already has an active transaction/)

    await connection.rollback()

    const [rows] = await connection.query<RowDataPacket[]>(
      'SELECT id FROM txn_items WHERE id = 99',
    )
    expect(rows).toEqual([])
  })
})
