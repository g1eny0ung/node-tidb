import mysql from 'mysql2/promise'
import type { Connection, Pool, PoolCluster, PoolClusterOptions } from 'mysql2/promise'
import {
  DEFAULT_TIDB_CLOUD_SSL,
  DEFAULT_TIDB_PORT,
  isTiDBCloudHost,
  normalizeConfig,
  type TiDBConnectionOptions,
  type TiDBExtraOptions,
  type TiDBPoolOptions,
} from './config.js'
import {
  TIDB_RETRYABLE_ERROR_CODES,
  isRetryableTiDBError,
  withTransaction,
  type TiDBTransactionMode,
  type TransactionOptions,
} from './transaction.js'
import {
  formatStaleReadTimestamp,
  withStaleRead,
  type StaleReadOptions,
} from './stale-read.js'
import {
  withReadEngine,
  withReplicaRead,
  type ReadEngine,
  type ReplicaReadMode,
} from './htap.js'
import {
  setTiDBSessionVariables,
  type TiDBSessionVariables,
} from './session.js'
import {
  getClusterInfo,
  getTiDBVersion,
  parseTiDBVersion,
  type ClusterNodeInfo,
  type TiDBVersionInfo,
} from './diagnostics.js'

export * from 'mysql2/promise'
export {
  DEFAULT_TIDB_CLOUD_SSL,
  DEFAULT_TIDB_PORT,
  isTiDBCloudHost,
  normalizeConfig,
  type TiDBConnectionOptions,
  type TiDBExtraOptions,
  type TiDBPoolOptions,
}
export {
  TIDB_RETRYABLE_ERROR_CODES,
  isRetryableTiDBError,
  withTransaction,
  type TiDBTransactionMode,
  type TransactionOptions,
}
export {
  formatStaleReadTimestamp,
  withStaleRead,
  type StaleReadOptions,
}
export {
  withReadEngine,
  withReplicaRead,
  type ReadEngine,
  type ReplicaReadMode,
}
export {
  setTiDBSessionVariables,
  type TiDBSessionVariables,
}
export {
  getClusterInfo,
  getTiDBVersion,
  parseTiDBVersion,
  type ClusterNodeInfo,
  type TiDBVersionInfo,
}

export function createConnection(
  config: string | TiDBConnectionOptions,
): Promise<Connection> {
  return mysql.createConnection(normalizeConfig(config))
}

export function createPool(config: string | TiDBPoolOptions): Pool {
  return mysql.createPool(normalizeConfig(config))
}

export function createPoolCluster(config?: PoolClusterOptions): PoolCluster {
  return mysql.createPoolCluster(config)
}

export type TiDBPromiseClient = Omit<
  typeof mysql,
  'createConnection' | 'createPool' | 'createPoolCluster'
> & {
  DEFAULT_TIDB_PORT: typeof DEFAULT_TIDB_PORT
  DEFAULT_TIDB_CLOUD_SSL: typeof DEFAULT_TIDB_CLOUD_SSL
  isTiDBCloudHost: typeof isTiDBCloudHost
  normalizeConfig: typeof normalizeConfig
  createConnection: typeof createConnection
  createPool: typeof createPool
  createPoolCluster: typeof createPoolCluster
  TIDB_RETRYABLE_ERROR_CODES: typeof TIDB_RETRYABLE_ERROR_CODES
  isRetryableTiDBError: typeof isRetryableTiDBError
  withTransaction: typeof withTransaction
  formatStaleReadTimestamp: typeof formatStaleReadTimestamp
  withStaleRead: typeof withStaleRead
  withReadEngine: typeof withReadEngine
  withReplicaRead: typeof withReplicaRead
  setTiDBSessionVariables: typeof setTiDBSessionVariables
  parseTiDBVersion: typeof parseTiDBVersion
  getTiDBVersion: typeof getTiDBVersion
  getClusterInfo: typeof getClusterInfo
}

const tidb: TiDBPromiseClient = {
  ...mysql,
  DEFAULT_TIDB_PORT,
  DEFAULT_TIDB_CLOUD_SSL,
  isTiDBCloudHost,
  normalizeConfig,
  createConnection,
  createPool,
  createPoolCluster,
  TIDB_RETRYABLE_ERROR_CODES,
  isRetryableTiDBError,
  withTransaction,
  formatStaleReadTimestamp,
  withStaleRead,
  withReadEngine,
  withReplicaRead,
  setTiDBSessionVariables,
  parseTiDBVersion,
  getTiDBVersion,
  getClusterInfo,
}

export default tidb
