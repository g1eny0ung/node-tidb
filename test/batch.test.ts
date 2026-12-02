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
      {
        sql: 'BATCH ON `id` LIMIT 250 DELETE FROM logs WHERE id < ?',
        rowsAsArray: false,
        nestTables: false,
      },
      [1000],
    )
    expect(result.numberOfJobs).toBe(4)
    expect(result.jobStatus).toBe('all succeeded')
  })

  it('works without params argument and handles array rows defensively', async () => {
    const conn = {
      query: vi.fn().mockResolvedValue([[[3, 'all succeeded']], []]),
    } as unknown as Connection & { query: ReturnType<typeof vi.fn> }

    const result = await batchDml(conn, 'DELETE FROM temp_data', { limit: 100 })
    expect(conn.query).toHaveBeenCalledWith({
      sql: 'BATCH LIMIT 100 DELETE FROM temp_data',
      rowsAsArray: false,
      nestTables: false,
    })
    expect(result.numberOfJobs).toBe(3)
    expect(result.jobStatus).toBe('all succeeded')
  })

  it('returns preview metadata without fabricating job counts for DRY RUN', async () => {
    const sampleRows = [
      {
        'split statement examples':
          'DELETE FROM `test`.`logs` WHERE (`id` BETWEEN 1 AND 2)',
      },
      {
        'split statement examples':
          'DELETE FROM `test`.`logs` WHERE (`id` BETWEEN 9 AND 10)',
      },
    ]
    const conn = {
      query: vi.fn().mockResolvedValue([sampleRows, []]),
    } as unknown as Connection & { query: ReturnType<typeof vi.fn> }

    const result = await batchDml(conn, 'DELETE FROM logs', {
      on: 'id',
      limit: 2,
      dryRun: true,
    })

    expect(result).toEqual({
      dryRun: true,
      numberOfJobs: null,
      jobStatus: 'dry run',
      statements: [
        'DELETE FROM `test`.`logs` WHERE (`id` BETWEEN 1 AND 2)',
        'DELETE FROM `test`.`logs` WHERE (`id` BETWEEN 9 AND 10)',
      ],
      rows: sampleRows,
    })
  })

  it('returns preview metadata for DRY RUN QUERY', async () => {
    const queryRows = [
      {
        'query statement':
          'SELECT `id` FROM `test`.`logs` ORDER BY IF(ISNULL(`id`),0,1),`id`',
      },
    ]
    const conn = {
      query: vi.fn().mockResolvedValue([queryRows, []]),
    } as unknown as Connection & { query: ReturnType<typeof vi.fn> }

    const result = await batchDml(
      conn,
      'DELETE FROM logs WHERE created_at < ?',
      ['2026-01-01'],
      { limit: 100, dryRun: 'query' },
    )

    expect(result).toEqual({
      dryRun: 'query',
      numberOfJobs: null,
      jobStatus: 'dry run',
      statements: [
        'SELECT `id` FROM `test`.`logs` ORDER BY IF(ISNULL(`id`),0,1),`id`',
      ],
      rows: queryRows,
    })
  })
})
