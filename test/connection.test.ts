import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createConnection, type Connection, type RowDataPacket } from '../src/index.js'

const runIntegration = Boolean(
  process.env.CI || process.env.TIDB_TEST_HOST || process.env.RUN_INTEGRATION_TESTS,
)

describe.skipIf(!runIntegration)('TiDB connection integration', () => {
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

  it('should connect to TiDB and query tidb_version()', async () => {
    const [rows] = await connection.query<RowDataPacket[]>(
      'SELECT tidb_version() AS version;',
    )

    expect(rows.length).toBeGreaterThan(0)
    expect(typeof rows[0]?.version).toBe('string')
  })
})
