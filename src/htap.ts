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

  try {
    const [rows] = await conn.query<RowDataPacket[]>(
      `SELECT @@SESSION.${variable} AS prev`,
    )
    const previousValue = rows[0]?.prev as string | undefined

    await conn.query(`SET SESSION ${variable} = ?`, [value])
    try {
      return await fn(conn)
    } finally {
      if (previousValue !== undefined) {
        await conn
          .query(`SET SESSION ${variable} = ?`, [previousValue])
          .catch(() => {})
      }
    }
  } finally {
    poolConn?.release()
  }
}

/**
 * Temporarily sets `tidb_isolation_read_engines` for the scope of `fn` and restores
 * the previous session value afterward.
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
