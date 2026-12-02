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
        typeCast: createVectorTypeCast(),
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
        'INSERT INTO batch_items (id, flag) VALUES (1, 1), (2, 1), (3, 1), (4, 1), (5, 1), (6, 0)',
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

    it('previews and executes non-transactional BATCH DML via batchDml', async () => {
      const dryRunPreview = await batchDml(
        connection,
        'DELETE FROM batch_items WHERE flag = ?',
        [1],
        { on: 'id', limit: 1, dryRun: true },
      )
      expect(dryRunPreview.dryRun).toBe(true)
      expect(dryRunPreview.numberOfJobs).toBeNull()
      expect(dryRunPreview.jobStatus).toBe('dry run')
      expect(dryRunPreview.statements.length).toBe(2)

      const dryRunQuery = await batchDml(
        connection,
        'DELETE FROM batch_items WHERE flag = ?',
        [1],
        { on: 'id', limit: 1, dryRun: 'query' },
      )
      expect(dryRunQuery.dryRun).toBe('query')
      expect(dryRunQuery.numberOfJobs).toBeNull()
      expect(dryRunQuery.jobStatus).toBe('dry run')
      expect(dryRunQuery.statements.length).toBe(1)

      const result = await batchDml(
        connection,
        'DELETE FROM batch_items WHERE flag = ?',
        [1],
        { on: 'id', limit: 2 },
      )

      expect(result.numberOfJobs).toBe(3)
      expect(result.jobStatus).toContain('succeeded')

      const [rows] = await connection.query<RowDataPacket[]>(
        'SELECT id FROM batch_items',
      )
      expect(rows).toEqual([{ id: 6 }])
    })

    it('stores, queries, and automatically decodes TiDB VECTOR columns without explicit columns', async ({
      skip,
    }) => {
      if (!supportsVector) {
        skip()
      }

      await connection.query(`
        CREATE TABLE IF NOT EXISTS vector_items (
          id INT PRIMARY KEY,
          label TEXT,
          embedding VECTOR(3)
        )
      `)
      await connection.query('TRUNCATE TABLE vector_items')

      await connection.query(
        'INSERT INTO vector_items (id, label, embedding) VALUES (?, ?, ?), (?, ?, ?)',
        [1, 'first', formatVector([1, 0, 0]), 2, '[1,2,3]', formatVector([0, 1, 0])],
      )

      const distFn = vectorDistanceFunction('cosine')
      const [rows] = await connection.query<RowDataPacket[]>(
        `SELECT id, label, embedding, ${distFn}(embedding, ?) AS dist FROM vector_items ORDER BY dist ASC`,
        [formatVector([1, 0, 0])],
      )

      expect(rows[0]?.id).toBe(1)
      expect(rows[0]?.label).toBe('first')
      expect(rows[0]?.embedding).toEqual([1, 0, 0])
      expect(Number(rows[0]?.dist)).toBeCloseTo(0, 5)
      expect(rows[1]?.label).toBe('[1,2,3]')
      expect(rows[1]?.embedding).toEqual([0, 1, 0])
    })
  },
)
