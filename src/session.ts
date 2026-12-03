import type { Connection } from 'mysql2/promise'
import type { ReadEngine, ReplicaReadMode } from './htap.js'

export interface TiDBSessionVariables {
  tidb_txn_mode?: '' | 'optimistic' | 'pessimistic'
  tidb_isolation_read_engines?: string | readonly ReadEngine[]
  tidb_replica_read?: ReplicaReadMode
  tidb_mem_quota_query?: number
  tidb_snapshot?: string
  tidb_enable_clustered_index?: 'ON' | 'OFF' | 'INT_ONLY'
  tidb_multi_statement_mode?: 'ON' | 'OFF' | 'WARN'
  tidb_allow_batch_cop?: 0 | 1 | 2
  max_execution_time?: number
}

const ALLOWED_SESSION_VARIABLES: ReadonlySet<keyof TiDBSessionVariables> =
  new Set([
    'tidb_txn_mode',
    'tidb_isolation_read_engines',
    'tidb_replica_read',
    'tidb_mem_quota_query',
    'tidb_snapshot',
    'tidb_enable_clustered_index',
    'tidb_multi_statement_mode',
    'tidb_allow_batch_cop',
    'max_execution_time',
  ])

/**
 * Sets one or more typed TiDB session variables on a single connection using parameterized queries.
 *
 * Requires an individual `Connection` (or a `PoolConnection` borrowed via `pool.getConnection()`).
 * Passing a `Pool` is rejected because `SET SESSION` only affects a single connection.
 */
export async function setTiDBSessionVariables(
  connection: Connection & { getConnection?: never },
  variables: TiDBSessionVariables,
): Promise<void> {
  if (
    connection &&
    'getConnection' in connection &&
    typeof (connection as { getConnection?: unknown }).getConnection ===
      'function'
  ) {
    throw new TypeError(
      'setTiDBSessionVariables() requires a single Connection (or borrowed PoolConnection), not a Pool. ' +
        'Acquire a connection with pool.getConnection() first so session variables apply consistently.',
    )
  }

  const entries = Object.entries(variables).filter(
    ([, value]) => value !== undefined,
  ) as [keyof TiDBSessionVariables, unknown][]

  if (entries.length === 0) {
    return
  }

  const assignments: string[] = []
  const params: unknown[] = []

  for (const [key, rawValue] of entries) {
    if (!ALLOWED_SESSION_VARIABLES.has(key)) {
      throw new RangeError(`Unsupported TiDB session variable: "${String(key)}"`)
    }
    assignments.push(`SESSION ${key} = ?`)
    params.push(Array.isArray(rawValue) ? rawValue.join(',') : rawValue)
  }

  await connection.query(`SET ${assignments.join(', ')}`, params)
}
