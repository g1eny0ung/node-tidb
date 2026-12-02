import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  createConnection,
  createPool,
  getClusterInfo,
  getTiDBVersion,
  setTiDBSessionVariables,
  withReadEngine,
  withReplicaRead,
  type Connection,
  type RowDataPacket,
} from '../src/index.js'

const runIntegration = Boolean(
  process.env.CI || process.env.TIDB_TEST_HOST || process.env.RUN_INTEGRATION_TESTS,
)

describe.skipIf(!runIntegration)(
  'HTAP, session variables & diagnostics TiDB integration',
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
  })

  afterAll(async () => {
    await connection?.end()
  })

  it('fetches structured TiDB version and cluster info', async () => {
    const version = await getTiDBVersion(connection)
    expect(version.releaseVersion).toBeTruthy()
    expect(version.raw).toContain('Release Version:')

    const nodes = await getClusterInfo(connection)
    expect(nodes.length).toBeGreaterThan(0)
    expect(nodes.some((n) => n.type === 'tidb')).toBe(true)
  })

  it('applies and restores HTAP read engine, replica read, and session variables', async () => {
    await withReadEngine(connection, ['tikv', 'tidb'], async (tx) => {
      const [rows] = await tx.query<RowDataPacket[]>(
        'SELECT @@SESSION.tidb_isolation_read_engines AS engines',
      )
      expect(String(rows[0]?.engines)).toContain('tikv')
    })

    await withReplicaRead(connection, 'closest-replicas', async (tx) => {
      const [rows] = await tx.query<RowDataPacket[]>(
        'SELECT @@SESSION.tidb_replica_read AS mode',
      )
      expect(rows[0]?.mode).toBe('closest-replicas')
    })

    await setTiDBSessionVariables(connection, {
      tidb_txn_mode: 'pessimistic',
      max_execution_time: 10000,
    })

    const [rows] = await connection.query<RowDataPacket[]>(
      'SELECT @@SESSION.tidb_txn_mode AS mode, @@SESSION.max_execution_time AS timeout',
    )
    expect(rows[0]?.mode).toBe('pessimistic')
    expect(Number(rows[0]?.timeout)).toBe(10000)
  })

  it('restores pooled HTAP settings and reads diagnostics when rowsAsArray is true', async () => {
    const pool = createPool({
      host: process.env.TIDB_TEST_HOST ?? '127.0.0.1',
      port: process.env.TIDB_TEST_PORT
        ? Number(process.env.TIDB_TEST_PORT)
        : undefined,
      user: process.env.TIDB_TEST_USER ?? 'root',
      password: process.env.TIDB_TEST_PASSWORD,
      connectionLimit: 1,
      rowsAsArray: true,
    })

    try {
      const version = await getTiDBVersion(pool)
      expect(version.releaseVersion).toBeTruthy()

      const [beforeRows] = await pool.query<RowDataPacket[]>(
        'SELECT @@SESSION.tidb_replica_read',
      )
      const originalMode = (beforeRows[0] as unknown as unknown[])?.[0]

      await withReplicaRead(pool, 'closest-replicas', async (tx) => {
        const [insideRows] = await tx.query<RowDataPacket[]>(
          'SELECT @@SESSION.tidb_replica_read',
        )
        expect((insideRows[0] as unknown as unknown[])?.[0]).toBe(
          'closest-replicas',
        )
      })

      const [afterRows] = await pool.query<RowDataPacket[]>(
        'SELECT @@SESSION.tidb_replica_read',
      )
      expect((afterRows[0] as unknown as unknown[])?.[0]).toBe(originalMode)
    } finally {
      await pool.end()
    }
  })
})
