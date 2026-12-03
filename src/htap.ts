import type {
  Connection,
  Pool,
  PoolConnection,
  RowDataPacket,
} from 'mysql2/promise'

export type ReadEngine = 'tikv' | 'tiflash' | 'tidb'

export type ReplicaReadMode =
  | 'leader'
  | 'follower'
  | 'leader-and-follower'
  | 'closest-replicas'
  | 'closest-adaptive'
  | 'prefer-leader'

const VALID_READ_ENGINES: ReadonlySet<string> = new Set([
  'tikv',
  'tiflash',
  'tidb',
])

const VALID_REPLICA_READ_MODES: ReadonlySet<string> = new Set([
  'leader',
  'follower',
  'leader-and-follower',
  'closest-replicas',
  'closest-adaptive',
  'prefer-leader',
])

function isPool(target: Connection | Pool): target is Pool {
  return (
    'getConnection' in target && typeof target.getConnection === 'function'
  )
}

function extractSingleColumnValue(row: unknown, column: string): unknown {
  if (row == null) {
    return undefined
  }
  if (Array.isArray(row)) {
    return row[0]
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

async function withSessionVariable<T>(
  connOrPool: Connection | Pool,
  variable: 'tidb_isolation_read_engines' | 'tidb_replica_read',
  value: string,
  fn: (connection: Connection) => Promise<T>,
): Promise<T> {
  const poolConn: PoolConnection | null = isPool(connOrPool)
    ? await connOrPool.getConnection()
    : null
  const conn: Connection = poolConn ?? (connOrPool as Connection)
  let shouldDestroyPoolConn = false

  try {
    const [rows] = await conn.query<RowDataPacket[]>({
      sql: `SELECT @@SESSION.${variable} AS prev`,
      rowsAsArray: false,
      nestTables: false,
    })
    const previousValue = extractSingleColumnValue(rows[0], 'prev') as
      | string
      | undefined

    if (previousValue === undefined || previousValue === null) {
      throw new Error(
        `Failed to read previous value of session variable "${variable}"`,
      )
    }

    await conn.query(`SET SESSION ${variable} = ?`, [value])

    let fnResult!: T
    let fnError: unknown
    let fnThrew = false

    try {
      fnResult = await fn(conn)
    } catch (error) {
      fnThrew = true
      fnError = error
    }

    let restoreError: unknown
    let restoreFailed = false

    try {
      await conn.query(`SET SESSION ${variable} = ?`, [previousValue])
    } catch (error) {
      restoreFailed = true
      restoreError = error
      shouldDestroyPoolConn = true
    }

    if (fnThrew) {
      throw fnError
    }
    if (restoreFailed) {
      throw restoreError
    }
    return fnResult
  } finally {
    if (poolConn) {
      if (shouldDestroyPoolConn && typeof poolConn.destroy === 'function') {
        poolConn.destroy()
      } else {
        poolConn.release()
      }
    }
  }
}

/**
 * Temporarily sets `tidb_isolation_read_engines` for the scope of `fn` and restores
 * the previous session value afterward.
 *
 * When passing a `Connection`, it must be used exclusively for the duration of this call;
 * concurrent calls sharing the same `Connection` can overwrite each other's session state.
 * Pass a `Pool` for concurrent workloads.
 */
export async function withReadEngine<T>(
  connOrPool: Connection | Pool,
  engines: ReadEngine | readonly ReadEngine[],
  fn: (connection: Connection) => Promise<T>,
): Promise<T> {
  const list = Array.isArray(engines) ? engines : [engines]
  if (list.length === 0) {
    throw new RangeError('At least one read engine must be specified')
  }

  for (const engine of list) {
    if (!VALID_READ_ENGINES.has(engine)) {
      throw new RangeError(
        `Invalid TiDB read engine "${String(engine)}". Expected one of: tikv, tiflash, tidb.`,
      )
    }
  }

  return withSessionVariable(
    connOrPool,
    'tidb_isolation_read_engines',
    list.join(','),
    fn,
  )
}

/**
 * Temporarily sets `tidb_replica_read` for the scope of `fn` and restores
 * the previous session value afterward.
 *
 * When passing a `Connection`, it must be used exclusively for the duration of this call;
 * concurrent calls sharing the same `Connection` can overwrite each other's session state.
 * Pass a `Pool` for concurrent workloads.
 */
export async function withReplicaRead<T>(
  connOrPool: Connection | Pool,
  mode: ReplicaReadMode,
  fn: (connection: Connection) => Promise<T>,
): Promise<T> {
  if (!VALID_REPLICA_READ_MODES.has(mode)) {
    throw new RangeError(
      `Invalid TiDB replica read mode "${String(mode)}".`,
    )
  }

  return withSessionVariable(connOrPool, 'tidb_replica_read', mode, fn)
}
