import { describe, expect, it, vi } from 'vitest'
import type { Connection } from 'mysql2/promise'
import { batchDml, buildBatchDmlSql } from '../src/index.js'

describe('buildBatchDmlSql', () => {
  it('builds BATCH DML statements with optional ON column and DRY RUN', () => {
    expect(
      buildBatchDmlSql('DELETE FROM logs WHERE created_at < ?', {
        limit: 1000,
      }),
    ).toBe('BATCH LIMIT 1000 DELETE FROM logs WHERE created_at < ?')

    expect(
      buildBatchDmlSql('UPDATE items SET active = 0 WHERE expired = 1', {
        on: 'id',
        limit: 500,
      }),
    ).toBe('BATCH ON `id` LIMIT 500 UPDATE items SET active = 0 WHERE expired = 1')

    expect(
      buildBatchDmlSql('DELETE FROM logs', {
        on: 'id',
        limit: 200,
        dryRun: true,
      }),
    ).toBe('BATCH ON `id` LIMIT 200 DRY RUN DELETE FROM logs')

    expect(
      buildBatchDmlSql('DELETE FROM logs', {
        limit: 200,
        dryRun: 'query',
      }),
    ).toBe('BATCH LIMIT 200 DRY RUN QUERY DELETE FROM logs')
  })

  it('validates limit, column name, and DML verb', () => {
    expect(() =>
      buildBatchDmlSql('DELETE FROM logs', { limit: 0 }),
    ).toThrow(RangeError)
    expect(() =>
      buildBatchDmlSql('DELETE FROM logs', { limit: 1.5 }),
    ).toThrow(RangeError)
    expect(() =>
      buildBatchDmlSql('SELECT * FROM logs', { limit: 100 }),
    ).toThrow(RangeError)
    expect(() =>
      buildBatchDmlSql('DELETE FROM logs', { on: '   ', limit: 100 }),
    ).toThrow(RangeError)
  })
})

describe('batchDml', () => {
  it('executes parameterized BATCH DML and parses summary row', async () => {
    const conn = {
      query: vi.fn().mockResolvedValue([
        [{ 'NUMBER OF JOBS': 4, 'JOB STATUS': 'all succeeded' }],
        [],
      ]),
    } as unknown as Connection & { query: ReturnType<typeof vi.fn> }

    const result = await batchDml(
      conn,
      'DELETE FROM logs WHERE id < ?',
      [1000],
      { on: 'id', limit: 250 },
    )

    expect(conn.query).toHaveBeenCalledWith(
      'BATCH ON `id` LIMIT 250 DELETE FROM logs WHERE id < ?',
      [1000],
    )
    expect(result.numberOfJobs).toBe(4)
    expect(result.jobStatus).toBe('all succeeded')
  })

  it('works without params argument', async () => {
    const conn = {
      query: vi.fn().mockResolvedValue([
        [{ 'NUMBER OF JOBS': 1, 'JOB STATUS': 'all succeeded' }],
        [],
      ]),
    } as unknown as Connection & { query: ReturnType<typeof vi.fn> }

    const result = await batchDml(conn, 'DELETE FROM temp_data', { limit: 100 })
    expect(conn.query).toHaveBeenCalledWith(
      'BATCH LIMIT 100 DELETE FROM temp_data',
    )
    expect(result.numberOfJobs).toBe(1)
  })
})
