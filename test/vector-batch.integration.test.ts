import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  batchDml,
  createConnection,
  createVectorTypeCast,
  formatVector,
  vectorDistanceFunction,
  type Connection,
  type RowDataPacket,
} from '../src/index.js'

const runIntegration = Boolean(
  process.env.CI || process.env.TIDB_TEST_HOST || process.env.RUN_INTEGRATION_TESTS,
)

describe.skipIf(!runIntegration)(
  'Vector Search & Batch DML TiDB integration',
  () => {
    let connection: Connection
    let supportsVector = false

    beforeAll(async () => {
      connection = await createConnection({
        host: process.env.TIDB_TEST_HOST ?? '127.0.0.1',
        port: process.env.TIDB_TEST_PORT
          ? Number(process.env.TIDB_TEST_PORT)
          : undefined,
        user: process.env.TIDB_TEST_USER ?? 'root',
        password: process.env.TIDB_TEST_PASSWORD,
        typeCast: createVectorTypeCast({ columns: ['embedding'] }),
      })

      await connection.query('CREATE DATABASE IF NOT EXISTS tidb_driver_test')
      await connection.query('USE tidb_driver_test')
      await connection.query(`
        CREATE TABLE IF NOT EXISTS batch_items (
          id INT PRIMARY KEY,
          flag INT NOT NULL
        )
      `)
      await connection.query('TRUNCATE TABLE batch_items')
      await connection.query(
        'INSERT INTO batch_items (id, flag) VALUES (1, 1), (2, 1), (3, 1), (4, 0)',
      )

      try {
        await connection.query("SELECT VEC_COSINE_DISTANCE('[1,0]', '[1,0]')")
        supportsVector = true
      } catch {
        supportsVector = false
      }
    })

    afterAll(async () => {
      if (connection) {
        await connection
          .query('DROP TABLE IF EXISTS batch_items')
          .catch(() => {})
        await connection
          .query('DROP TABLE IF EXISTS vector_items')
          .catch(() => {})
        await connection.end()
      }
    })

    it('executes non-transactional BATCH DML via batchDml', async () => {
      const result = await batchDml(
        connection,
        'DELETE FROM batch_items WHERE flag = ?',
        [1],
        { on: 'id', limit: 2 },
      )

      expect(result.numberOfJobs).toBeGreaterThanOrEqual(1)
      expect(result.jobStatus).toContain('succeeded')

      const [rows] = await connection.query<RowDataPacket[]>(
        'SELECT id FROM batch_items',
      )
      expect(rows).toEqual([{ id: 4 }])
    })

    it('stores, queries, and decodes TiDB VECTOR columns', async ({ skip }) => {
      if (!supportsVector) {
        skip()
      }

      await connection.query(`
        CREATE TABLE IF NOT EXISTS vector_items (
          id INT PRIMARY KEY,
          embedding VECTOR(3)
        )
      `)
      await connection.query('TRUNCATE TABLE vector_items')

      await connection.query(
        'INSERT INTO vector_items (id, embedding) VALUES (?, ?), (?, ?)',
        [1, formatVector([1, 0, 0]), 2, formatVector([0, 1, 0])],
      )

      const distFn = vectorDistanceFunction('cosine')
      const [rows] = await connection.query<RowDataPacket[]>(
        `SELECT id, embedding, ${distFn}(embedding, ?) AS dist FROM vector_items ORDER BY dist ASC`,
        [formatVector([1, 0, 0])],
      )

      expect(rows[0]?.id).toBe(1)
      expect(rows[0]?.embedding).toEqual([1, 0, 0])
      expect(Number(rows[0]?.dist)).toBeCloseTo(0, 5)
    })
  },
)
