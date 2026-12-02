import type { Connection, Pool, RowDataPacket } from 'mysql2/promise'

export interface TiDBVersionInfo {
  raw: string
  releaseVersion?: string
  edition?: string
  gitCommitHash?: string
  gitBranch?: string
  utcBuildTime?: string
  goVersion?: string
  raceEnabled?: boolean
  checkTableBeforeDrop?: boolean
  store?: string
}

export interface ClusterNodeInfo {
  type: string
  instance: string
  statusAddress: string
  version: string
  gitHash: string
  startTime: string
  uptime: string
  serverId?: number
}

/**
 * Parses the multi-line output of `SELECT tidb_version()` into a structured object.
 */
export function parseTiDBVersion(raw: string): TiDBVersionInfo {
  const info: TiDBVersionInfo = { raw }

  for (const line of raw.split(/\r?\n/)) {
    const colonIdx = line.indexOf(':')
    if (colonIdx === -1) {
      continue
    }

    const key = line.slice(0, colonIdx).trim()
    const value = line.slice(colonIdx + 1).trim()

    switch (key) {
      case 'Release Version':
        info.releaseVersion = value
        break
      case 'Edition':
        info.edition = value
        break
      case 'Git Commit Hash':
        info.gitCommitHash = value
        break
      case 'Git Branch':
        info.gitBranch = value
        break
      case 'UTC Build Time':
        info.utcBuildTime = value
        break
      case 'GoVersion':
        info.goVersion = value
        break
      case 'Race Enabled':
        info.raceEnabled = value.toLowerCase() === 'true'
        break
      case 'Check Table Before Drop':
        info.checkTableBeforeDrop = value.toLowerCase() === 'true'
        break
      case 'Store':
        info.store = value
        break
    }
  }

  return info
}

/**
 * Queries `SELECT tidb_version()` and returns parsed TiDB version metadata.
 */
export async function getTiDBVersion(
  connOrPool: Connection | Pool,
): Promise<TiDBVersionInfo> {
  const [rows] = await connOrPool.query<RowDataPacket[]>(
    'SELECT tidb_version() AS version',
  )
  const raw = String(rows[0]?.version ?? '')
  return parseTiDBVersion(raw)
}

/**
 * Queries `INFORMATION_SCHEMA.CLUSTER_INFO` and returns cluster topology nodes.
 */
export async function getClusterInfo(
  connOrPool: Connection | Pool,
): Promise<ClusterNodeInfo[]> {
  const [rows] = await connOrPool.query<RowDataPacket[]>(
    'SELECT TYPE, INSTANCE, STATUS_ADDRESS, VERSION, GIT_HASH, START_TIME, UPTIME, SERVER_ID FROM INFORMATION_SCHEMA.CLUSTER_INFO',
  )

  return rows.map((row) => ({
    type: String(row.TYPE ?? ''),
    instance: String(row.INSTANCE ?? ''),
    statusAddress: String(row.STATUS_ADDRESS ?? ''),
    version: String(row.VERSION ?? ''),
    gitHash: String(row.GIT_HASH ?? ''),
    startTime: String(row.START_TIME ?? ''),
    uptime: String(row.UPTIME ?? ''),
    ...(row.SERVER_ID !== undefined && row.SERVER_ID !== null
      ? { serverId: Number(row.SERVER_ID) }
      : {}),
  }))
}
