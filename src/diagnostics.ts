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

function getRowField(
  row: unknown,
  column: string,
  index: number,
): unknown {
  if (row == null) {
    return undefined
  }
  if (Array.isArray(row)) {
    return row[index]
  }
  if (typeof row === 'object') {
    const record = row as Record<string, unknown>
    if (column in record) {
      return record[column]
    }
    for (const value of Object.values(record)) {
      if (
        value &&
        typeof value === 'object' &&
        !Array.isArray(value) &&
        column in (value as Record<string, unknown>)
      ) {
        return (value as Record<string, unknown>)[column]
      }
    }
  }
  return undefined
}

/**
 * Queries `SELECT tidb_version()` and returns parsed TiDB version metadata.
 */
export async function getTiDBVersion(
  connOrPool: Connection | Pool,
): Promise<TiDBVersionInfo> {
  const [rows] = await connOrPool.query<RowDataPacket[]>({
    sql: 'SELECT tidb_version() AS version',
    rowsAsArray: false,
    nestTables: false,
  })
  const raw = String(getRowField(rows[0], 'version', 0) ?? '')
  return parseTiDBVersion(raw)
}

/**
 * Queries `INFORMATION_SCHEMA.CLUSTER_INFO` and returns cluster topology nodes.
 */
export async function getClusterInfo(
  connOrPool: Connection | Pool,
): Promise<ClusterNodeInfo[]> {
  const [rows] = await connOrPool.query<RowDataPacket[]>({
    sql: 'SELECT TYPE, INSTANCE, STATUS_ADDRESS, VERSION, GIT_HASH, START_TIME, UPTIME, SERVER_ID FROM INFORMATION_SCHEMA.CLUSTER_INFO',
    rowsAsArray: false,
    nestTables: false,
  })

  return rows.map((row) => {
    const serverId = getRowField(row, 'SERVER_ID', 7)
    return {
      type: String(getRowField(row, 'TYPE', 0) ?? ''),
      instance: String(getRowField(row, 'INSTANCE', 1) ?? ''),
      statusAddress: String(getRowField(row, 'STATUS_ADDRESS', 2) ?? ''),
      version: String(getRowField(row, 'VERSION', 3) ?? ''),
      gitHash: String(getRowField(row, 'GIT_HASH', 4) ?? ''),
      startTime: String(getRowField(row, 'START_TIME', 5) ?? ''),
      uptime: String(getRowField(row, 'UPTIME', 6) ?? ''),
      ...(serverId !== undefined && serverId !== null
        ? { serverId: Number(serverId) }
        : {}),
    }
  })
}
