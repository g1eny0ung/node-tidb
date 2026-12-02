import { describe, expect, it, vi } from 'vitest'
import type { Connection } from 'mysql2/promise'
import {
  getClusterInfo,
  getTiDBVersion,
  parseTiDBVersion,
} from '../src/index.js'

const SAMPLE_VERSION = `Release Version: v8.5.0
Edition: Community
Git Commit Hash: abcdef1234567890
Git Branch: HEAD
UTC Build Time: 2025-12-01 10:00:00
GoVersion: go1.23.4
Race Enabled: false
Check Table Before Drop: false
Store: unistore`

describe('parseTiDBVersion', () => {
  it('parses SELECT tidb_version() output into structured fields', () => {
    const parsed = parseTiDBVersion(SAMPLE_VERSION)

    expect(parsed).toEqual({
      raw: SAMPLE_VERSION,
      releaseVersion: 'v8.5.0',
      edition: 'Community',
      gitCommitHash: 'abcdef1234567890',
      gitBranch: 'HEAD',
      utcBuildTime: '2025-12-01 10:00:00',
      goVersion: 'go1.23.4',
      raceEnabled: false,
      checkTableBeforeDrop: false,
      store: 'unistore',
    })
  })
})

describe('getTiDBVersion & getClusterInfo', () => {
  it('queries and parses TiDB version', async () => {
    const conn = {
      query: vi.fn().mockResolvedValue([[{ version: SAMPLE_VERSION }], []]),
    } as unknown as Connection

    const info = await getTiDBVersion(conn)
    expect(info.releaseVersion).toBe('v8.5.0')
    expect(info.store).toBe('unistore')
  })

  it('queries and maps INFORMATION_SCHEMA.CLUSTER_INFO', async () => {
    const conn = {
      query: vi.fn().mockResolvedValue([
        [
          {
            TYPE: 'tidb',
            INSTANCE: '127.0.0.1:4000',
            STATUS_ADDRESS: '127.0.0.1:10080',
            VERSION: '8.5.0',
            GIT_HASH: 'abcdef',
            START_TIME: '2026-12-02T00:00:00Z',
            UPTIME: '10m',
            SERVER_ID: 1,
          },
        ],
        [],
      ]),
    } as unknown as Connection

    const nodes = await getClusterInfo(conn)
    expect(nodes).toEqual([
      {
        type: 'tidb',
        instance: '127.0.0.1:4000',
        statusAddress: '127.0.0.1:10080',
        version: '8.5.0',
        gitHash: 'abcdef',
        startTime: '2026-12-02T00:00:00Z',
        uptime: '10m',
        serverId: 1,
      },
    ])
  })

  it('passes rowsAsArray: false, nestTables: false and handles array rows defensively', async () => {
    const versionConn = {
      query: vi.fn().mockResolvedValue([[[SAMPLE_VERSION]], []]),
    } as unknown as Connection & { query: ReturnType<typeof vi.fn> }

    const info = await getTiDBVersion(versionConn)
    expect(versionConn.query).toHaveBeenCalledWith({
      sql: 'SELECT tidb_version() AS version',
      rowsAsArray: false,
      nestTables: false,
    })
    expect(info.releaseVersion).toBe('v8.5.0')

    const clusterConn = {
      query: vi.fn().mockResolvedValue([
        [
          [
            'tidb',
            '127.0.0.1:4000',
            '127.0.0.1:10080',
            '8.5.8',
            'abcdef',
            '2026-12-02T00:00:00Z',
            '10m',
            2,
          ],
        ],
        [],
      ]),
    } as unknown as Connection & { query: ReturnType<typeof vi.fn> }

    const nodes = await getClusterInfo(clusterConn)
    expect(clusterConn.query).toHaveBeenCalledWith({
      sql: 'SELECT TYPE, INSTANCE, STATUS_ADDRESS, VERSION, GIT_HASH, START_TIME, UPTIME, SERVER_ID FROM INFORMATION_SCHEMA.CLUSTER_INFO',
      rowsAsArray: false,
      nestTables: false,
    })
    expect(nodes[0]).toEqual({
      type: 'tidb',
      instance: '127.0.0.1:4000',
      statusAddress: '127.0.0.1:10080',
      version: '8.5.8',
      gitHash: 'abcdef',
      startTime: '2026-12-02T00:00:00Z',
      uptime: '10m',
      serverId: 2,
    })
  })
})
